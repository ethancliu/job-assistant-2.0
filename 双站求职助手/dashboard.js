(() => {
  "use strict";
  const $=id=>document.getElementById(id);
  const all=q=>Array.from(document.querySelectorAll(q));
  const make=(name,content="",cls="")=>{
    const node=document.createElement(name);
    node.textContent=content;node.className=cls;
    if(name==="button")node.type="button";
    return node;
  };
  const installed=location.protocol==="chrome-extension:"&&!!globalThis.chrome?.scripting&&!!globalThis.chrome?.tabs;
  let sourceInboxTab=installed?Number(location.hash.match(/^#follow-tab=([1-9]\d{0,9})$/)?.[1])||null:null;
  if(installed&&!sourceInboxTab){
    try{
      const value=Number(sessionStorage.getItem("dual-inbox-tab"));
      if(Number.isInteger(value)&&value>0)sourceInboxTab=value;
    }catch{}
  }
  if(installed&&(!globalThis.JobFit||!globalThis.Duo||!globalThis.DualBrowser||!globalThis.DualRunner||!globalThis.Job51||!globalThis.Liepin)){
    $("status").textContent="扩展文件缺失或版本不一致。请将新版完整解压到原目录，重新加载扩展并重新打开工作台。";
    $("status").className="status error";
    $("demo").disabled=true;
    return;
  }
  const labels={match:"匹配",pending:"待检查",review:"待复核",skip:"已排除",old:"已处理",sent:"已投递",chat:"已点沟通",unknown:"待核实"};
  const examples=[
    ["job51","AI Agent 开发工程师","示例甲公司","上海-浦东新区","2.5-4万","3-5年经验","本科","Python LangGraph MCP RAG FastAPI"],
    ["liepin","大模型应用开发工程师","示例乙公司","杭州-余杭区","薪资面议","3-5年","本科","RAG 向量检索 Milvus LangChain"],
    ["job51","AI 应用开发工程师","示例丙公司","苏州-工业园区","1.8-2.8万","经验不限","本科","智能问数 Python FastAPI"],
    ["liepin","智能体开发工程师","示例丁公司","上海-徐汇区","30-50k","5-10年","本科","多智能体"],
    ["job51","AI 应用开发实习生","示例戊公司","杭州","200元/天","经验不限","本科","数据分析"],
    ["liepin","大模型算法研究员","示例己公司","上海","35-55k","3-5年","硕士","训练"],
    ["job51","AI 应用开发工程师","示例庚公司","南京","2-3.5万","3-5年经验","本科","Python"],
    ["liepin","大模型应用工程师","示例辛公司","杭州","25-45k","3-5年","硕士","RAG"],
    ["job51","Python 后端开发（智能体）","示例壬公司","苏州","2-3.5万","1-3年经验","本科","工具调用"],
    ["liepin","AI 工程师","示例癸公司","上海","面议","3-5年","本科","大模型应用"],
    ["liepin","智能体研发工程师","示例子公司","苏州","18-30k·14薪","3年以上","本科","多智能体 NL2SQL LangGraph"],
    ["job51","大模型应用开发工程师","示例丑公司","杭州","1.5-2万","3-4年经验","本科","Python Elasticsearch 评测"]
  ].map(([site,title,company,city,salary,experience,education,tags],i)=>({site,id:"sample"+i,title,company,city,salary,experience,education,tags,description:"负责开发 "+tags+(i===11?" 大模型应用":"") ,sample:true}));
  const records=new Map();
  let followStore=null,followRows=[],followMax=25;
  const followStatuses=new Map();
  let log=null,active=null,demo=!installed,filter="all",max=25,logMax=50,scheduled=false,dbError="";
  const messages=(s,cls="")=>{$("status").textContent=s;$("status").className="status "+cls;};
  const checks=name=>all('input[name="'+name+'"]');
  const selected=name=>checks(name).filter(x=>x.checked).map(x=>x.value);
  function nav(name){
    for(const b of all("[data-nav]")){
      b.classList.toggle("active",b.dataset.nav===name);
      $(b.dataset.nav).hidden=b.dataset.nav!==name;
    }
    if(name==="history")drawLog();
    window.scrollTo(0,0);
    if(name==="follow")return loadFollow();
  }
  all("[data-nav],[data-go]").forEach(b=>b.onclick=()=>nav(b.dataset.nav||b.dataset.go));
  function fill(c){
    for(const k of ["years","degree","minK","exclude","depth"])$(k).value=k==="minK"&&!c[k]?"":String(c[k]);
    for(const s of Duo.sites)$("limit-"+s).value=String(c.limits[s]);
    $("chat").checked=c.chat!==false;
    $("expand").checked=c.expand!==false;
    $("cross").checked=!!c.cross;
    for(const [name,values] of [["platform",c.sites],["city",c.cities.split(",")],["dir",c.dirs]])checks(name).forEach(x=>x.checked=values.includes(x.value));
  }
  function settings(){
    return {chat:$("chat").checked,expand:$("expand").checked,sites:selected("platform"),cities:selected("city").join(","),dirs:selected("dir"),
      limits:Object.fromEntries(Duo.sites.map(s=>[s,Number($("limit-"+s).value)])),
      degree:$("degree").value,years:Number($("years").value),minK:Number($("minK").value),depth:Number($("depth").value),exclude:$("exclude").value.trim(),cross:$("cross").checked};
  }
  function valid(){
    const c=settings();
    if(!$("config").reportValidity())return null;
    if(!c.sites.length||!c.cities||!c.dirs.length){messages("请至少选择一个平台、一个城市和一个岗位方向。","error");return null;}
    if(c.sites.some(s=>!Number.isInteger(c.limits[s])||c.limits[s]<1||c.limits[s]>150)||![30,60,100].includes(c.depth)){
      messages("请检查各站每日名额和每组查看上限。","error");return null;
    }
    if(installed)try{localStorage.setItem("dual-profile",JSON.stringify(c));}catch{messages("无法保存筛选条件，请检查本机存储权限。","error");return null;}
    return c;
  }
  function totals(){
    const cfg=settings();
    $("locked").hidden=Duo.enabled();
    $("start").disabled=!!active||!installed||!log||!Duo.enabled()||!cfg.sites.length;
    $("scan").disabled=!!active||!installed||!log||!cfg.sites.length;
    for(const s of Duo.sites){
      const on=cfg.sites.includes(s);
      const rows=log?.today(s)||[];
      const num=rows.filter(r=>r.status==="sent").length;
      $("used-"+s).textContent=dbError?"—":String(rows.length);
      $("meter-"+s).max=Math.max(1,cfg.limits[s]);
      $("meter-"+s).value=rows.length;
      const chats=rows.filter(r=>r.status==="chat").length;
      if(s==="liepin")$("chat").disabled=!on||!!active;
      $("stat-"+s).textContent="已投 "+num+(s==="liepin"?" · 已点沟通 "+chats:"")+" · 待核实 "+(rows.length-num-chats);
      $("limit-"+s).disabled=!on||!!active;
      $("source-"+s).disabled=!on||!!active;
      $("site-"+s).classList.toggle("off",!on);
    }
    const total=installed?cfg.sites.reduce((n,s)=>n+(Number($("source-"+s).value)?1:Duo.queries(cfg,s).length),0):0;
    const budgets=cfg.sites.map(s=>Duo.names[s]+"剩余 "+Math.max(0,cfg.limits[s]-(log?.today(s).length||0))+" 次");
    $("remaining").textContent=budgets.join(" · ");
    $("start").disabled ||= !!log&&cfg.sites.every(s=>log.today(s).length>=cfg.limits[s]);
    $("summary").textContent=cfg.sites.map(s=>Duo.names[s]).join(" + ")+" · "+(installed?total+" 组搜索":"模拟筛选")+" · "+(cfg.cross?"当天跨站去重":"仅站内去重");
    if(!$("history").hidden)drawLog();
  }
  function card(job,result){
    const block=make("div","","card"),top=make("div","","cardtop"),details=make("div","","desc");
    const link=!job.sample&&Duo.publicURL(job);
    const title=make(link?"a":"strong",job.title);
    if(link){title.href=link;title.rel="noreferrer";title.target="_blank";}
    top.append(make("span",Duo.names[job.site],"tag "+(job.site==="job51"?"tag51":"taglp")),title,make("span",result.label||labels[result.status],"tag "+result.status));
    for(const x of [job.company,job.city,job.salary,job.experience,job.education])if(x)details.append(make("span",x));
    block.append(top,details,make("p",result.reason));
    if(result.skills?.length&&["match","review","sent","chat"].includes(result.status)){
      const tags=make("div","","tags");
      result.skills.slice(0,7).forEach(x=>tags.append(make("span",x)));
      block.append(tags);
    }
    return block;
  }
  function draw(){
    scheduled=false;
    const rows=[...records.values()];
    $("listTitle").textContent=demo?"模拟职位":"筛选结果";
    $("count").textContent=rows.length+" 个职位";
    $("filters").replaceChildren();$("rows").replaceChildren();
    const order=["all","sent","chat","match","unknown","review","pending","skip","old"];
    const groups=Object.fromEntries(order.map(k=>[k,k==="all"?rows:rows.filter(x=>x.result.status===k)]));
    $("nSeen").textContent=String(rows.length);
    $("nGood").textContent=String(groups.sent.length+groups.chat.length+groups.match.length+groups.unknown.length);
    $("nSent").textContent=String(groups.sent.length);
    $("nChat").textContent=String(groups.chat.length);
    $("nCheck").textContent=String(groups.unknown.length);
    if(!groups[filter].length)filter="all";
    for(const k of order){
      if(!groups[k].length&&!["match","review","skip"].includes(k))continue;
      const button=make("button",(labels[k]||"全部")+" "+groups[k].length,filter===k?"active":"");
      button.disabled=!groups[k].length;
      button.onclick=()=>{filter=k;max=25;draw();};
      $("filters").append(button);
    }
    const subset=groups[filter].sort((a,b)=>order.indexOf(a.result.status)-order.indexOf(b.result.status)||(b.result.score||0)-(a.result.score||0)||b.result.skills.length-a.result.skills.length);
    if(!subset.length)$("rows").append(make("div",active?"正在读取职位…":"点击「只筛选」查看候选，或先试筛模拟职位。","empty"));
    subset.slice(0,max).forEach(x=>$("rows").append(card(x.job,x.result)));
    $("more").hidden=max>=subset.length;
  }
  function report(job,result){
    const {site,id,title,city,company,experience,salary,education,sample}=job;
    const url=sample?"":Duo.publicURL(job);
    records.set(Duo.key(job),{job:{site,id,title,city,company,experience,salary,education,sample,url},result});
    if(!scheduled){scheduled=true;requestAnimationFrame(draw);}
  }
  function resetRows(sample=false){
    demo=sample;records.clear();filter="all";max=25;
    for(const s of Duo.sites){
      $("state-"+s).className="substatus";
      $("state-"+s).textContent=selected("platform").includes(s)?(sample?"离线试筛":"准备就绪"):"本轮未启用";
    }
    draw();
  }
  const logRows=()=> (log?.read()||[]).filter(x=>$("siteFilter").value==="all"||x.site===$("siteFilter").value);
  const stamp=at=>new Date(at+28800000).toISOString().slice(0,19).replace("T"," ");
  function drawLog(){
    const rows=logRows();
    $("logTitle").textContent="共 "+rows.length+" 条 · 已点沟通 "+rows.filter(x=>x.status==="chat").length+" · 待核实 "+rows.filter(x=>x.status==="unknown").length;
    $("export").disabled=rows.length===0;
    $("logRows").replaceChildren();
    if(!rows.length)$("logRows").append(make("div",dbError||(installed?"暂无投递记录":"离线试用不读取或写入真实记录。"),"empty"));
    for(const row of rows.slice(0,logMax)){
      const reason=[stamp(row.at)+"（北京时间）",row.receipt,row.reason].filter(Boolean).join(" · ");
      const block=card(row,{status:row.status,reason,skills:row.skills||[]});
      if(installed&&row.status==="unknown"&&row.action!=="chat"&&Duo.valid(row)){
        const btn=make("button","只读回查","link");
        btn.disabled=!!active;
        btn.onclick=()=>verifyRow(row);
        block.append(btn);
      }
      $("logRows").append(block);
    }
    $("moreLog").hidden=rows.length<=logMax;
  }
  async function verifyRow(row){
    if(!installed||!log||active)return;
    active=new AbortController();
    busy(true);
    const msg=$("verifyStatus");
    msg.hidden=false;
    msg.textContent="只读回查中 · "+row.title;
    const check=()=>{if(active.signal.aborted)throw Error("已停止回查。");};
    try{
      await navigator.locks.request("dual-task-v1",{ifAvailable:true},async lock=>{
        if(!lock)throw Error("另一个工作台正在执行任务。");
        await log.reload();
        const saved=log.read().find(r=>Duo.same(r,row)&&r.at===row.at);
        if(saved?.status!=="unknown")throw Error("记录已更新，请查看最新状态。");
        const sent=await DualRunner.verify(saved,check);
        const reason=sent?"原职位已显示申请成功":"仍未查到已投标记，请核对平台投递记录";
        if(sent){
          await log.finish(saved,"sent",reason);
          const current=records.get(Duo.key(saved));
          if(current?.result.status==="unknown")report(saved,{...current.result,status:"sent",reason});
        }
        msg.textContent=row.company+" · "+row.title+" · "+reason+"。未重新投递。";
      });
    }catch(e){msg.textContent=e.message||"回查中断，请查看网站提示。";}
    finally{active=null;busy(false);}
  }
  function simulate(){
    if(active)return;
    const cfg=valid();if(!cfg)return;
    resetRows(true);
    for(const s of cfg.sites){
      const rows=examples.filter(j=>j.site===s).map(job=>({job,result:Duo.assess(job,cfg)}));
      rows.forEach(({job,result})=>report(job,result));
      $("state-"+s).textContent="模拟 "+rows.length+" 个 · 匹配 "+rows.filter(x=>x.result.status==="match").length+" 个";
    }
    messages(dbError||"当前只使用虚构职位，不联网，不占用名额。调整条件可查看变化。",dbError?"error":"");
  }
  async function refresh(){
    if(!installed||active)return;
    $("refresh").disabled=true;
    try{
      const tabs=await DualBrowser.sources();
      for(const site of Duo.sites){
        const box=$("source-"+site),old=box.value;
        const relevant=tabs.filter(t=>t.site===site);
        box.replaceChildren(new Option("按城市和方向依次搜索","auto"));
        box.value="auto";
        relevant.forEach((t,i)=>box.add(new Option((i+1)+" · "+t.title,String(t.id))));
        if(relevant.some(t=>String(t.id)===old))box.value=old;
      }
      totals();
    }catch{messages("未能获取搜索页，请检查扩展网站权限。","error");}
    finally{$("refresh").disabled=false;}
  }
  const sources=()=>Object.fromEntries(Duo.sites.map(site=>[site,$("source-"+site).value]));
  function busy(value){
    for(const id of ["fields","demo","reset","refresh"])$(id).disabled=value;
    for(const b of checks("platform"))b.disabled=value;
    $("start").hidden=$("scan").hidden=value;
    $("stop").hidden=!value;$("stop").disabled=false;
    followControls();
    totals();
  }
  function followControls(){
    $("followStart").disabled=!!active||!followStore||!followRows.some(row=>row.site==="liepin"&&!["已发送","发送结果待核实","会话已发过"].includes(followStatuses.get(Duo.key(row))));
    $("inboxStart").disabled=!!active||!followStore;
    $("inboxCheck").disabled=!!active||!installed||!log;
    $("inboxOpen").disabled=!!active||!installed||!log;
    $("followMessage").disabled=!!active;
  }
  function drawFollow(){
    const panel=$("followRows");
    panel.replaceChildren();
    for(const row of followRows.slice(0,followMax)){
      const status=followStatuses.get(Duo.key(row));
      panel.append(card(row,{status:status==="已发送"?"sent":status==="发送结果待核实"?"unknown":"old",
        label:status==="已发送"?"已复聊":status==="发送结果待核实"?"待核实":row.site==="liepin"?"历史记录":"已投递",
        reason:status||(row.site==="liepin"?"启动后检查是否已有会话":"在前程无忧 App 查找会话")}));
    }
    if(!followRows.length)panel.append(make("p","暂无有职位链接的历史记录。","empty"));
    $("followMore").hidden=followRows.length<=followMax;
    followControls();
  }
  async function loadFollow(){
    if(!installed||active||!log)return;
    try{
      followStore||=await Duo.database("role-desk-follow-up");
      if(active)return;
      await log.reload();
      followRows=DualRunner.followCandidates(log.read());
      for(const row of await followStore.all()){
        followStatuses.set(Duo.key(row),{sent:"已发送",duplicate:"会话已发过",unknown:"发送结果待核实"}[row.status]);
      }
      drawFollow();
    }catch(e){$("followStatus").textContent=e.message||"无法读取复聊记录。";}
  }
  $("followMore").onclick=()=>{followMax+=25;drawFollow();};
  $("followCopy").onclick=async()=>{
    try{
      const content=$("followMessage").value.trim();
      if(!content)throw Error("请先填写招呼语。");
      await navigator.clipboard.writeText(content);
      $("followStatus").textContent="招呼语已复制。";
    }catch(e){$("followStatus").textContent=e.message||"复制失败，请手动选中文字。";}
  };
  $("followStop").onclick=()=>active?.abort();
  async function checkInbox(requestAccess=false){
    if(active||!installed||!log)return;
    active=new AbortController();
    const signal=active.signal,status=$("followStatus");
    const check=()=>{if(signal.aborted)throw Error("已停止检查。");};
    $("followStop").hidden=false;busy(true);
    status.textContent="正在检查猎聘标签页和历史会话列表。";
    try{
      if(requestAccess)await DualBrowser.authorizeInbox();
      check();
      await navigator.locks.request("dual-task-v1",{ifAvailable:true},async lock=>{
        if(!lock)throw Error("另一个工作台正在执行任务。");
        const page=await DualBrowser.driver(check).inbox(sourceInboxTab);
        const result=await page.call("inboxRead");
        check();
        if(result.type!=="list")throw Error(result.reason||"无法读取会话列表。");
        status.textContent="已连接 "+page.host+"。当前读到 "+result.rows.length+" 个会话。"+(result.loading?"列表还在加载。":"");
      });
    }catch(e){status.textContent=e.message||"无法检查猎聘会话列表。";}
    finally{active=null;$("followStop").hidden=true;busy(false);}
  }
  $("inboxCheck").onclick=()=>checkInbox(true);
  $("inboxOpen").onclick=async()=>{
    if(active||!installed||!log)return;
    active=new AbortController();
    const status=$("followStatus");
    busy(true);
    status.textContent="正在打开猎聘标签页。";
    try{
      sourceInboxTab=await DualBrowser.openInboxTab();
      try{sessionStorage.setItem("dual-inbox-tab",String(sourceInboxTab));}catch{}
      status.textContent="已绑定刚打开的猎聘标签页。请在猎聘展开「我的通讯」，再回到这里点击「连接并检查猎聘」。";
    }catch(e){status.textContent=e.message||"无法打开猎聘。";}
    finally{active=null;busy(false);}
  };
  async function startFollow(inbox){
    if(active||!log||!followStore)return;
    const message=$("followMessage").value.trim(),status=$("followStatus");
    if(!message||message.length>200){
      status.textContent="请填写 1 到 200 字的招呼语。";return;
    }
    try{localStorage.setItem("dual-follow-prefs",JSON.stringify({message}));}catch{}
    active=new AbortController();
    $("followStop").hidden=false;busy(true);
    status.textContent="正在逐条核对猎聘历史会话。";
    try{
      await navigator.locks.request("dual-task-v1",{ifAvailable:true},async lock=>{
        if(!lock)throw Error("另一个工作台正在执行任务。");
        if(inbox){
          const result=await DualRunner.followInbox({store:followStore,message,signal:active.signal,sourceTab:sourceInboxTab,
            progress:text=>status.textContent=text});
          const reasons=result.skipReasons.map(([reason,count])=>reason+" "+count+" 条").join(" · ");
          status.textContent="本轮结束。已发送 "+result.sent+" 条，跳过 "+result.skipped+" 条，待核实 "+result.unknown+" 条。"+(reasons?" 跳过详情 · "+reasons:"");
          return;
        }
        await log.reload();
        followRows=DualRunner.followCandidates(log.read());
        const result=await DualRunner.followUp({rows:followRows,store:followStore,message,signal:active.signal,
          report(row,text){followStatuses.set(Duo.key(row),text);status.textContent=row.title+" · "+text;drawFollow();}});
        status.textContent="本轮结束，发送 "+result.sent+" 条。详情见复聊名单。";
      });
    }catch(e){status.textContent=e.message||"复聊中断，请查看网页提示。";}
    finally{active=null;$("followStop").hidden=true;busy(false);await loadFollow();}
  }
  $("followStart").onclick=()=>startFollow(false);
  $("inboxStart").onclick=()=>startFollow(true);
  function progress(s,st){
    $("state-"+s).textContent="已检查 "+st.examined+" 个 · "+(st.unresolved?"本轮跳过待核实 "+st.unresolved+" 个 · ":"")+st.message;
    $("state-"+s).className="substatus "+(st.problem?"error":st.done?"":"busy");
  }
  async function run(live,cfg,choices){
    if(!installed||!cfg||active||!log||!navigator.locks||(live&&!Duo.enabled()))return;
    active=new AbortController();
    busy(true);resetRows();
    messages(live?"投递中。请保留工作台和任务标签页。":"正在筛选并核对详情，不会提交简历。","busy");
    try{
      await navigator.locks.request("dual-task-v1",{ifAvailable:true},async lock=>{
        if(!lock)throw Error("另一个工作台正在执行任务，请勿同时运行。");
        await log.reload();totals();
        const status=await DualRunner.run({cfg,sources:choices,live,inspectOnly:!live,log,signal:active.signal,report,progress,update:totals});
        if(Object.values(status).some(t=>t.problem))messages("本轮已结束，请查看上方各站提示和待核实记录。","error");
        else if(Object.values(status).some(t=>t.unresolved))messages("本轮结束。未收到回执的职位已跳过，不会重投，可在「投递记录」中只读回查。");
        else messages(live?"本轮结束，可在投递记录中查看结果。":"仅筛选已完成，未投递。正式投递时会重新搜索并复核详情。");
      });
    }catch(e){messages(e.message||"任务中断，请核对投递记录。","error");}
    finally{
      for(const row of records.values())if(row.result.status==="pending"){
        row.result={...row.result,status:"review",reason:"本轮已结束，此职位尚未完成核对"};
      }
      active=null;busy(false);draw();
    }
  }
  $("scan").onclick=()=>run(false,valid(),sources());
  $("start").onclick=()=>run(true,valid(),sources());
  $("stop").onclick=()=>{active?.abort();$("stop").disabled=true;messages("正在停止，请稍候。");};
  $("more").onclick=()=>{max+=25;draw();};
  $("moreLog").onclick=()=>{logMax+=50;drawLog();};
  $("siteFilter").onchange=()=>{logMax=50;drawLog();};
  $("demo").onclick=simulate;
  $("refresh").onclick=refresh;
  $("config").onsubmit=e=>e.preventDefault();
  $("config").onchange=()=>{
    if(active)return;
    totals();
    if(demo)simulate();
    else if(valid()){resetRows();messages(dbError||"条件已更新，可重新筛选。",dbError?"error":"");}
  };
  $("reset").onclick=()=>{fill(Duo.defaults);for(const s of Duo.sites)$("source-"+s).value="auto";$("config").onchange();};
  $("export").onclick=()=>{
    const escapeCell=x=>'"'+String(x??"").replace(/^\s*[=+\-@]/,m=>"'"+m).replaceAll('"','""')+'"';
    const rows=[["北京时间","平台","职位","公司","城市","薪资","状态","核实说明","匹配依据","链接"],...logRows().map(r=>[stamp(r.at),Duo.names[r.site],r.title,r.company,r.city,r.salary,labels[r.status],r.receipt||"",r.reason||"",Duo.publicURL(r)])];
    const a=make("a");
    a.href=URL.createObjectURL(new Blob(["\ufeff"+rows.map(row=>row.map(escapeCell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8;"}));
    a.download="双站投递记录-"+Duo.day()+".csv";
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
  };
  window.addEventListener("pagehide",()=>active?.abort());
  async function init(){
    $("mode").textContent=installed?"本机扩展":"离线试用";
    $("offline").hidden=installed;$("liveArea").hidden=$("refresh").hidden=!installed;
    all(".choice").forEach(x=>x.hidden=!installed);
    try{fill(installed?{...Duo.defaults,...JSON.parse(localStorage.getItem("dual-profile")||"{}")}:Duo.defaults);}catch{fill(Duo.defaults);}
    totals();
    if(!installed){simulate();if(location.hash==="#help")nav("help");return;}
    draw();
    try{
      if(!navigator.locks)throw Error();
      const history=Duo.ledger(await Duo.database());
      await history.reload();log=history;
      $("followNav").hidden=false;
      try{
        const prefs=JSON.parse(localStorage.getItem("dual-follow-prefs")||"{}");
        if(typeof prefs.message==="string")$("followMessage").value=prefs.message;
      }catch{}
      totals();
      messages("请先登录所选网站，核对默认在线简历及随附材料。");
      await refresh();
      if(sourceInboxTab){
        await nav("follow");
        await checkInbox();
      }
      window.addEventListener("focus",async()=>{
        if(!active)try{await log.reload();}catch{}
        totals();
      });
      setInterval(totals,60000);
    }catch{
      dbError="无法打开本机记录，已禁用联网任务。请检查浏览器存储权限。";
      log=null;totals();messages(dbError,"error");
    }
  }
  init();
})();
