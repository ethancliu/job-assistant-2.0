(() => {
  "use strict";
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const candidateOrigin="https://c.liepin.com/*";
  async function authorizeInbox(){
    const manifest=chrome.runtime.getManifest();
    if(!manifest.optional_host_permissions?.includes(candidateOrigin))
      throw Error("Chrome 仍在使用旧版扩展权限（"+manifest.version+"）。请在扩展管理页重新加载原扩展，再重新打开工作台。");
    if(!chrome.permissions?.request)throw Error("此浏览器无法从工作台申请网站权限。请从猎聘网页点击工具栏扩展图标。");
    const granted=await chrome.permissions.request({origins:[candidateOrigin]});
    if(!granted)throw Error("Chrome 尚未授权访问猎聘。请点击「连接并检查猎聘」，在浏览器提示中允许访问。");
  }
  async function openInboxTab(){
    const tab=await chrome.tabs.create({url:"https://c.liepin.com/",active:true});
    if(!Number.isInteger(tab?.id)||tab.id<1)throw Error("浏览器未能打开猎聘标签页。");
    return tab.id;
  }
  async function sources(){
    const urls=chrome.runtime.getManifest().host_permissions;
    const tabs=await chrome.tabs.query({url:urls});
    return tabs.flatMap(t=>Duo.sites.filter(s=>t.url&&Duo.allowed(s,t.url)&&Duo.portal(s).isSearch(t.url))
      .map(site=>({id:t.id,site,title:t.title||Duo.names[site]})));
  }
  function driver(check){
    async function open(site,entry,existing){
      const p=Duo.portal(site),detail=!!entry.id;
      const legal=url=>entry.inbox?site==="liepin"&&!!existing&&Duo.inboxAllowed(url):
        Duo.allowed(site,url)&&(detail?p.identify(url)===entry.id:p.isSearch(url));
      const receipt=url=>detail&&Duo.allowed(site,url)&&p.isReceipt?.(url,entry.id);
      if(!existing&&!legal(entry.url))throw Error("目标网址不属于选定网站的职位页。");
      check();
      const tabId=existing || (await chrome.tabs.create({url:entry.url,active:false})).id;
      let doc,receiptId,launcher;
      async function load(id,isReceipt=false){
        for(let i=0;i<60;i++){
          check();
          const t=await chrome.tabs.get(id);
          if(t.status==="complete"&&!t.pendingUrl&&t.url!=="about:blank"){
            if(!t.url||!(isReceipt?receipt(t.url):legal(t.url)))throw Error("网页已跳转，请检查登录、验证或站外申请提示。");
            let result;
            try{[result]=await chrome.scripting.executeScript({
              target:{tabId:id},files:["matcher.js","core.js",site+".js","page.js"]
            });}catch(e){
              if(/could not load file|cannot load file/i.test(e.message))throw Error("文件缺失，请完整解压双站求职助手，重新加载扩展并关闭旧工作台。"+e.message);
              throw e;
            }
            if(!result?.documentId)throw Error("浏览器无法读取职位页，请检查扩展权限。");
            return {tabId:id,documentIds:[result.documentId]};
          }
          await wait(400);
        }
        throw Error("网页加载超时，请查看保留的标签页。");
      }
      doc=await load(tabId);
      async function findReceipt(){
        if(!p.isReceipt||receiptId)return;
        const tabs=await chrome.tabs.query({url:"https://jobs.51job.com/applysuccess.php*"});
        const candidates=tabs.filter(t=>(t.id===tabId||t.openerTabId===tabId)&&receipt(t.url));
        if(candidates.length!==1)return;
        receiptId=candidates[0].id;
        doc=await load(receiptId,true);
      }
      async function call(op,data={}){
        check();
        if(op==="result"&&site==="job51"&&!receiptId)await findReceipt();
        const invoke=async()=>{
          check();
          const [r]=await chrome.scripting.executeScript({
            target:doc,func:(cmd,args)=>{
              if(typeof globalThis.JobFit?.evaluate!=="function"||typeof globalThis.DualPage!=="function"||!globalThis.Duo?.portal(args.site))
                return {type:"blocked",reason:"扩展文件缺失或版本不一致，请重新加载双站求职助手。"};
              return globalThis.DualPage(cmd,args);
            },args:[op,{...data,site}]
          });
          if(!r?.result)throw Error("页面未返回可识别的结果。");
          return r.result;
        };
        try{
          return await invoke();
        }catch(error){
          check();
          // Only read operations can be retried after a full page transition.
          if(op==="list"&&launcher){doc=await load(tabId);launcher=false;return invoke();}
          if(op==="next"){launcher=true;return {type:"next"};}
          if(detail && p.isReceipt && ["apply","confirm","result"].includes(op)){
            await wait(800);check();await findReceipt();
            if(receiptId){
              if(op==="result")return invoke();
              return {type:op==="apply"?"clicked":"confirmed"};
            }
          }
          if(detail&&op==="result"&&!receiptId){
            const tab=await chrome.tabs.get(tabId);
            if(legal(tab.url)&&(!tab.pendingUrl||legal(tab.pendingUrl))){
              const previous=doc.documentIds[0];
              const current=await load(tabId);
              if(current.documentIds[0]!==previous){
                doc=current;
                const inspected=await call("inspect",{job:data.job});
                return inspected.type==="blocked"?inspected:{type:"recheck"};
              }
            }
          }
          throw Error("页面已关闭、跳转或无法识别。请检查网站提示。");
        }
      }
      async function release(id,test){
        try{
          const t=await chrome.tabs.get(id);
          if(!t.pendingUrl&&t.url&&test(t.url))await chrome.tabs.remove(id);
        }catch{}
      }
      return {
        call,async next(){
          const r=await call("next");
          if(r.type==="next")launcher=true;
          return r;
        },
        async close(){
          if(existing)return;
          if(receiptId&&receiptId!==tabId)await release(receiptId,receipt);
          await release(tabId,u=>legal(u)||receipt(u));
        }
      };
    }
    async function inspectInbox(tab){
      const page=await open("liepin",{inbox:true},tab.id);
      const probe=await page.call("inboxProbe");
      if(probe.type==="blocked")throw Error(probe.reason);
      const url=Duo.inboxAllowed(tab.pendingUrl)?tab.pendingUrl:tab.url;
      return probe.type==="available"?{...page,host:new URL(url).hostname}:null;
    }
    async function inbox(sourceTab){
      if(Number.isInteger(sourceTab)&&sourceTab>0){
        let tab;
        try{tab=await chrome.tabs.get(sourceTab);}
        catch{throw Error("绑定的猎聘标签页已关闭。请从猎聘页面重新点击工具栏里的「双站求职助手」。");}
        check();
        if(!Duo.inboxAllowed(tab.url)&&!Duo.inboxAllowed(tab.pendingUrl))
          throw Error(tab.url?"绑定的标签页已经离开猎聘。可在工作台重新打开并绑定猎聘。":
            "Chrome 未提供绑定标签页的网址。请点击「连接并检查猎聘」授予网站访问权限。");
        const page=await inspectInbox(tab);
        if(!page)throw Error("已连接 "+new URL(tab.url||tab.pendingUrl).hostname+"。请在这个猎聘标签页中展开「我的通讯」，然后重试检查。");
        return page;
      }
      // Filter the URLs Chrome exposes locally instead of asking it to match patterns.
      const tabs=(await chrome.tabs.query({})).filter(tab=>Duo.inboxAllowed(tab.url)||Duo.inboxAllowed(tab.pendingUrl));
      const matches=[];
      let firstError;
      const ready=tabs.filter(tab=>tab.status==="complete"&&!tab.pendingUrl);
      for(const tab of ready.length?ready:tabs){
        if(!tab.id)continue;
        try{
          const page=await inspectInbox(tab);
          if(page)matches.push(page);
        }catch(error){check();firstError||=error;}
      }
      if(matches.length>1)throw Error("请只保留一个打开猎聘历史会话列表的标签页。");
      if(!matches.length){
        if(firstError)throw firstError;
        if(!tabs.length){
          const granted=await chrome.permissions?.contains?.({origins:[candidateOrigin]});
          if(granted===false)throw Error("Chrome 尚未授予猎聘网站访问权限。请点击「连接并检查猎聘」进行授权。");
          throw Error("Chrome 未返回猎聘标签页。请点「打开并绑定猎聘」，在该标签页展开「我的通讯」后再检查。");
        }
        throw Error("已找到猎聘标签页，但未读到会话列表。请在该页展开「我的通讯」或「我的沟通」。");
      }
      return matches[0];
    }
    return {open,inbox,wait};
  }
  globalThis.DualBrowser={sources,driver,authorizeInbox,openInboxTab};
})();
