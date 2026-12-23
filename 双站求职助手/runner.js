(() => {
  "use strict";
  // Open an independent detail page. No submission command or nonce is passed.
  async function verify(job,check,driver=DualBrowser.driver(check)){
    check();
    if(!Duo.valid(job)||!job.company||!job.title||job.action==="chat")throw Error("该记录无法回查投递状态。");
    const fresh=await driver.open(job.site,job);
    let sent=false;
    for(let i=0;i<7;i++){
      if(i)await driver.wait(500);
      check();
      const info=await fresh.call("inspect",{job});
      if(!info||info.type==="blocked")throw Error(info?.reason||"请检查网站提示。");
      if(info.type==="old"){
        sent=!!info.job&&Duo.valid(info.job)&&Duo.same(job,info.job);
        break;
      }
      if(!["waiting","partial","ready","chatOnly"].includes(info.type))break;
    }
    await fresh.close();
    check();
    return sent;
  }
  async function run({cfg,sources,live,inspectOnly=false,log,signal,report,progress,update},mockDriver) {
    if(live&&!Duo.enabled())throw Error("北京时间 2026 年 12 月 14 日起才能启动投递。");
    if(live && inspectOnly)throw Error("不能同时筛选预览和投递。");
    const date=Duo.day(),seen=new Set(),state={},queue=[];
    const check=()=>{
      if(signal.aborted)throw Error("本轮已停止，已提交的申请无法撤回。");
      if(Duo.day()!==date)throw Error("已跨过北京时间零点，本轮已停止。");
    };
    const driver=mockDriver||DualBrowser.driver(check);
    const pause=async ms=>{check();await driver.wait(ms);check();};
    for(const site of cfg.sites){
      const id=Number(sources[site]);
      const tasks=id?[{site,existing:id}]:Duo.queries(cfg,site);
      state[site]={done:false,examined:0,stale:0,unverified:0,unresolved:0,count:tasks.length,message:"等待开始"};
      tasks.forEach((task,index)=>queue.push({...task,index}));
    }
    queue.sort((a,b)=>a.index-b.index);
    const remaining=site=>!live||log.today(site,date).length<cfg.limits[site];
    function tell(site,message,done=false,problem=false) {
      Object.assign(state[site],{message,done,problem});
      progress(site,{...state[site]});
    }
    async function read(page,op,data){
      check();
      const response=op==="next"?await page.next():await page.call(op,data);
      if(!response||response.type==="blocked")throw Error(response?.reason||"网站需要人工处理。");
      return response;
    }
    let nextAt=0;
    async function processJob(original){
      const site=original.site,siteState=state[site];
      let job=original;
      const note=(status,reason)=>{
        const fit=Duo.assess(job,cfg);
        report(job,{...fit,status,reason:["sent","chat"].includes(status)?reason+" · "+fit.reason:reason});
      };
      const dup=log.duplicate(job,cfg);
      if(dup)return note("old",dup);
      while(Date.now()<nextAt){
        tell(site,"下一次投递前等待 "+Math.ceil((nextAt-Date.now())/1000)+" 秒");
        await pause(Math.max(1,Math.min(1000,nextAt-Date.now())));
      }
      check();
      tell(site,"核对详情 · "+job.title);
      const page=await driver.open(site,job);
      async function processDetail(){
        let info=await read(page,"inspect",{job});
        for(let i=0;i<12&&(["waiting","partial"].includes(info.type)||info.type==="chatOnly"&&i<2);i++){
          await pause(500);
          info=await read(page,"inspect",{job});
        }
        if(info.type==="expired"){siteState.unverified=0;return note("skip","职位已下线或审核中");}
        if(info.type==="old"){siteState.unverified=0;return note("old","平台显示已经投过");}
        if(!info.job||!Duo.valid(info.job)||!Duo.same(original,info.job)||!info.job.description?.trim()){
          const reason=info.reason||"没有核对到一致的职位详情";
          note("review",reason);
          if(++siteState.unverified>=3)throw Error("连续 3 个职位无法核实详情。"+reason+"，已保留当前页面。");
          return;
        }
        siteState.unverified=0;
        job=info.job;
        const result=Duo.assess(job,cfg);
        if(result.status!=="match")return report(job,result);
        const chatOnly=site==="liepin"&&info.type==="chatOnly";
        if(!live)return report(job,{...result,reason:result.reason+(chatOnly?" · 仅可聊一聊":info.type==="ready"?" · 可直接投递":" · 未找到投递入口")});
        if(chatOnly&&!cfg.chat)return note("review","仅可聊一聊，已按设置跳过");
        if(info.type!=="ready"&&!chatOnly)return note("review","没有唯一可用的单职位投递入口");
        if(log.duplicate(job,cfg))return note("old",log.duplicate(job,cfg));
        check();
        tell(site,(chatOnly?"点击聊一聊 · ":"投递中 · ")+job.company+" / "+job.title);
        const nonce=crypto.randomUUID();
        const rec=await log.reserve(job,cfg,date,chatOnly?"chat":"apply");
        update();
        let pending=true;
        const input=()=>({job,cfg,date,nonce,deadline:Date.now()+5000});
        try {
          if(signal.aborted||date!==Duo.day()){await log.finish(rec,"noClick");pending=false;check();}
          const click=await read(page,chatOnly?"chat":"apply",input());
          if(click.type==="noClick"){
            await log.finish(rec,"noClick");pending=false;
            return note("review","页面条件变化，未点击");
          }
          if(chatOnly){
            if(click.type!=="chatClicked")throw Error("无法核实聊一聊按钮状态。");
            nextAt=Date.now()+15000;
            await pause(1800);
            const checked=await read(page,"chatCheck",{job,nonce});
            if(checked.type!=="chatClicked")throw Error("沟通入口状态不明确。");
            await log.finish(rec,"chat");pending=false;
            note("chat","已点击聊一聊，未投简历");
            return;
          }
          if(click.type!=="clicked")throw Error("未能确认投递按钮状态。");
          nextAt=Date.now()+15000;
          let confirmed=false,needsConfirm=false;
          for(let i=0;i<22;i++){
            await pause(650);
            let receipt=await read(page,"result",{job,nonce});
            if(receipt.type==="recheck")break;
            needsConfirm=receipt.type==="confirm";
            if(receipt.type==="confirm"){
              if(confirmed)continue;
              confirmed=true;
              receipt=await read(page,"confirm",input());
              if(!["confirmed","sent"].includes(receipt.type))throw Error("未确认默认简历投递。");
            }
            if(!["waiting","confirmed","sent"].includes(receipt.type))throw Error("无法识别平台回执。");
            if(receipt.type==="sent"){
              await log.finish(rec,"sent");pending=false;
              note("sent","平台已确认投递");
              return;
            }
          }
          if(needsConfirm)throw Error("网站仍要求确认，请在原页面核实。");
          tell(site,"未收到回执，正在只读回查 · "+job.title);
          const sent=await verify(job,check,driver);
          const reason=sent?"原职位已显示申请成功":"回查仍未见已投标记，已占用名额，不会重投";
          await log.finish(rec,sent?"sent":"unknown",reason);
          pending=false;
          if(!sent)siteState.unresolved++;
          note(sent?"sent":"unknown",reason);
        }catch(e){
          if(!pending)throw e;
          await log.finish(rec,"unknown",e.message);
          note("unknown",e.message+" 已计入本站当日名额");
          throw Error(e.message+" 结果待核实，不会自动重试。");
        }finally{update();}
      }
      await processDetail();
      await page.close();
    }

    async function search(task){
      const {site,existing}=task,st=state[site];
      const label=existing?"所选搜索页":(task.index+1)+"/"+st.count+" · "+task.city+" "+task.word;
      tell(site,"读取 "+label);
      const page=await driver.open(site,task,existing);
      const visited=new Set();
      const start=st.examined;
      let pageChanged=false,repeat=0,empty=false;
      while(visited.size<cfg.depth&&remaining(site)){
        let listing;
        for(let i=0;i<45;i++){
          listing=await read(page,"list");
          if(listing.empty||listing.jobs?.length&&(!pageChanged||listing.jobs.some(j=>!visited.has(j.id))))break;
          if(i>=17&&(site!=="job51"||!listing.loading))break;
          if(i===17)tell(site,"前程无忧职位列表仍在加载，继续等待");
          if(i===44)break;
          await pause(550);
        }
        if(listing.empty){empty=visited.size===0;break;}
        if(!listing.jobs?.length)throw Error(listing.reason||"未识别到职位列表。请在网站完成搜索，在工作台中选择已打开的列表页。");
        const size=visited.size,batch=[];
        for(const job of listing.jobs){
          if(visited.size>=cfg.depth)break;
          if(site!==job.site||!Duo.valid(job))continue;
          visited.add(job.id);
          if(seen.has(Duo.key(job)))continue;
          seen.add(Duo.key(job)); st.examined++;
          const result=Duo.assess(job,cfg);
          const why=log.duplicate(job,cfg);
          if(why)Object.assign(result,{status:"old",reason:why,inspect:false});
          if((live||inspectOnly)&&result.inspect){
            report(job,{...result,status:"pending",reason:"等待核对职位详情"});
            batch.push({job,score:(result.status==="match"?100:0)+result.skills.length});
          }else report(job,result);
        }
        if(size===visited.size&&pageChanged)break;
        for(const {job} of batch.sort((a,b)=>b.score-a.score)){
          check();
          if(!remaining(site))break;
          await processJob(job);
        }
        tell(site,label+" · 本组已检查 "+visited.size+" 个");
        if(visited.size>=cfg.depth||!remaining(site))break;
        pageChanged=false;
        repeat=size===visited.size?repeat+1:0;
        if(repeat>=1){
          const more=await read(page,"next");
          if(more.type!=="next")break;
          pageChanged=true;repeat=0;
        }else await read(page,"scroll");
        await pause(1400);
      }
      st.stale=start===st.examined&&visited.size?st.stale+1:0;
      if(st.stale>=3)throw Error("多个搜索条件返回相同页面，请手动搜索并选择已有标签页。");
      await page.close();
      return empty;
    }
    for(const task of queue){
      check();
      const site=task.site,st=state[site];
      if(st.done)continue;
      if(!remaining(site)){tell(site,"今日已到上限",true);continue;}
      try{
        const empty=await search(task);
        check();
        if(!remaining(site))tell(site,"今日已到上限",true);
        else if(site==="job51"&&task.existing&&empty)tell(site,"所选前程无忧搜索页没有符合网站筛选条件的职位",true);
        else if(task.index+1===st.count)tell(site,live?"本轮投递结束":"筛选完成，未投递",true);
        else tell(site,"等待下一组搜索");
      }catch(error){
        tell(site,error.message||"页面异常，请核对。",true,true);
        check();
      }
    }
    return state;
  }
  function followCandidates(rows){
    return rows.filter(row=>Duo.valid(row)&&row.title&&row.company&&
      (row.status==="sent"||row.site==="liepin"&&["chat","unknown"].includes(row.status)));
  }
  const followSendGap=1200;
  const inboxSendGap=900;
  const followUnconfirmedGap=3000;
  const followPollDelays=[0,120,180,250,...Array(17).fill(450)];
  async function pollFollow(read,wait){
    let result;
    for(const delay of followPollDelays){
      if(delay)await wait(delay);
      result=await read();
      if(result.type!=="waiting")break;
    }
    return result;
  }
  async function followUp({rows,store,message,signal,report},mockDriver){
    const check=()=>{
      if(signal.aborted)throw Error("已停止复聊。");
    };
    const driver=mockDriver||DualBrowser.driver(check);
    const saved=await store.all();
    const savedJobs=new Set(saved.map(Duo.key));
    const savedChats=new Set(saved.filter(row=>row.conversation).map(row=>row.conversation));
    let sent=0,nextAt=0;
    if(typeof message!=="string"||!message.trim()||message.length>200)throw Error("请检查招呼语。");
    const candidates=followCandidates(rows).filter(row=>row.site==="liepin"&&!savedJobs.has(Duo.key(row)));
    for(const row of candidates){
      check();
      while(Date.now()<nextAt){
        await driver.wait(Math.min(500,nextAt-Date.now()));
        check();
      }
      report(row,"正在核对已有会话");
      const page=await driver.open(row.site,row);
      const nonce=crypto.randomUUID();
      const call=async op=>{
        check();
        const result=await page.call(op,{job:row,message,nonce,deadline:Date.now()+4000});
        if(!result||result.type==="blocked")throw Error(result?.reason||"会话状态无法确认。");
        return result;
      };
      const poll=op=>pollFollow(()=>call(op),ms=>driver.wait(ms));
      let record;
      try{
        const opened=await call("followOpen");
        const ready=opened.type==="opened"?await poll("followInspect"):opened;
        if(ready.type==="duplicate"||ready.type==="ready"&&ready.conversation&&savedChats.has(ready.conversation)){
          await store.add({site:row.site,id:row.id,date:Duo.day(),status:"duplicate",conversation:ready.conversation});
          report(row,"会话已发过");
          continue;
        }
        if(ready.type!=="ready"){
          report(row,ready.reason||"网页版会话未加载");
          continue;
        }
        record={site:row.site,id:row.id,date:Duo.day(),status:"unknown",conversation:ready.conversation};
        await store.add(record);
        if(ready.conversation)savedChats.add(ready.conversation);
        const click=await call("followSend");
        if(click.type==="skip"||click.type==="duplicate"){
          if(click.type==="duplicate"){
            await store.put({...record,status:"duplicate"});
          }else{
            await store.remove(record);
            if(ready.conversation)savedChats.delete(ready.conversation);
          }
          record=null;
          report(row,click.reason||"会话已发过");
          continue;
        }
        if(click.type!=="clicked")throw Error("无法确认发送按钮。");
        nextAt=Date.now()+followSendGap;
        const result=await poll("followResult");
        if(result.type==="sent"){
          await store.put({...record,status:"sent"});
          sent++;
          report(row,"已发送");
        }else{
          nextAt=Date.now()+followUnconfirmedGap;
          report(row,result.type==="failed"?"猎聘显示发送失败，待核实":"发送结果待核实");
        }
      }catch(error){
        if(record)report(row,"发送结果待核实");
        throw error;
      }finally{
        await page.close();
      }
    }
    return {sent};
  }
  async function followInbox({store,message,signal,progress,sourceTab},mockDriver){
    const check=()=>{if(signal.aborted)throw Error("已停止复聊。");};
    const driver=mockDriver||DualBrowser.driver(check);
    if(typeof message!=="string"||!message.trim()||message.length>200)throw Error("请检查招呼语。");
    check();
    const page=await driver.inbox(sourceTab);
    const saved=await store.all(),processed=new Set(saved.map(row=>row.id));
    const conversations=new Set(saved.map(row=>row.conversation).filter(Boolean));
    let sent=0,skipped=0,unknown=0,nextSendAt=0;
    const skipReasons=new Map();
    const skip=reason=>{
      skipped++;
      skipReasons.set(reason,(skipReasons.get(reason)||0)+1);
    };
    const pending=row=>!processed.has(row.id)&&!processed.has(row.legacyId);
    const call=async(op,data={})=>{
      check();
      const response=await page.call(op,{message,...data,deadline:Date.now()+4000});
      if(!response||response.type==="blocked")throw Error(response?.reason||"会话发生变化，请查看猎聘网页。");
      return response;
    };
    const poll=(op,args,onWaiting)=>pollFollow(async()=>{
      const response=await call(op,args);
      if(response.type==="waiting"&&response.reason)onWaiting?.(response.reason);
      return response;
    },ms=>driver.wait(ms));
    async function nextTarget(){
      const observed=new Set();
      let lastProgress=Date.now(),nextNudge=1500,checkingEnd=false;
      for(;;){
        const list=await call("inboxRead");
        if(!Array.isArray(list.rows))throw Error("未能读取历史会话列表。");
        const target=list.rows.find(pending);
        if(target)return target;
        const previous=observed.size;
        for(const row of list.rows)observed.add(row.id);
        if(observed.size>previous){
          lastProgress=Date.now();
          nextNudge=1500;
          checkingEnd=false;
        }
        const idle=Date.now()-lastProgress;
        if(idle>=45000)throw Error("猎聘连续 45 秒未加载出新会话，已发送 "+sent+" 条。请检查「我的通讯」后继续，已处理的会话会自动跳过。");
        const moved=await call("inboxNext");
        if(moved.type==="moved"){
          checkingEnd=false;
          await driver.wait(120);
          continue;
        }
        if(list.ended)return null;
        if(!list.hasMore&&!list.loading){
          if(checkingEnd)return null;
          checkingEnd=true;
          await driver.wait(400);
          continue;
        }
        checkingEnd=false;
        progress("正在加载更多历史会话 · 已发送 "+sent+" 条 · 已等待 "+Math.floor(idle/1000)+" 秒");
        if(list.hasMore&&idle>=nextNudge){
          // Re-enter the scroll threshold when the footer was already at the bottom.
          nextNudge=idle+Math.min(10000,nextNudge*2);
          if((await call("inboxNudge")).type==="moved"){
            await driver.wait(120);
            await call("inboxNext");
          }
        }
        await driver.wait(idle<2000?250:700);
      }
    }
    let discovered;
    do{
      discovered=false;
      if((await call("inboxReset")).type==="moved")await driver.wait(120);
      for(;;){
        const target=await nextTarget();
        if(!target)break;
        processed.add(target.id);
        discovered=true;
        progress("正在核对 "+target.name+" 的会话 · 已发送 "+sent+" 条");
        const args={target,nonce:crypto.randomUUID()};
        const open=await call("inboxOpen",args);
        const ready=open.type==="opened"?await poll("inboxInspect",args,reason=>{
          progress(target.name+" · "+reason+" · 已发送 "+sent+" 条");
        }):open;
        const conversation=ready.conversation||target.ref;
        if(ready.type==="duplicate"||conversation&&conversations.has(conversation)){
          await store.add({site:"liepin",id:target.id,date:Duo.day(),status:"duplicate",conversation});
          skip("已复聊");
          continue;
        }
        if(ready.type!=="ready"){skip(ready.reason||"会话窗口未能核对");continue;}
        while(Date.now()<nextSendAt){
          await driver.wait(nextSendAt-Date.now());
          check();
        }
        const record={site:"liepin",id:target.id,date:Duo.day(),status:"unknown",conversation};
        await store.add(record);
        const click=await call("inboxSend",args);
        if(click.type==="skip"||click.type==="duplicate"){
          if(click.type==="duplicate")await store.put({...record,status:"duplicate"});
          else await store.remove(record);
          skip(click.reason||"已复聊");
          continue;
        }
        if(click.type!=="clicked")throw Error("无法确认是否已发送，请查看当前会话。");
        nextSendAt=Date.now()+inboxSendGap;
        if(conversation)conversations.add(conversation);
        const result=await poll("inboxResult",args);
        if(result.type==="sent"){
          await store.put({...record,status:"sent"});
          sent++;
          progress("已向 "+target.name+" 发送招呼语 · 共发送 "+sent+" 条");
        }else{
          unknown++;
          nextSendAt=Date.now()+followUnconfirmedGap;
          progress(target.name+" · "+(result.type==="failed"?"猎聘显示发送失败":"未收到发送回执")+" · 待核实");
        }
      }
    }while(discovered);
    return {sent,skipped,unknown,skipReasons:[...skipReasons]};
  }
  globalThis.DualRunner={run,verify,followCandidates,followUp,followInbox};
})();
