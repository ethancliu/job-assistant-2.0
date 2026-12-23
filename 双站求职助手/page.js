(() => {
  "use strict";
  // This file is loaded into the extension's isolated world, never into the site's own JS environment.
  const mismatch={type:"blocked",reason:"页面或职位已经变化，请核对。"};
  const stop=reason=>({type:"blocked",reason});
  const text=el=>Duo.clean(el?.matches?.("input")?el.value:el?.innerText??el?.textContent);
  const enabled=el=>!!el?.isConnected && !el.closest(":disabled,[disabled],[aria-disabled=true],[inert],[hidden]") && el.getClientRects().length>0;
  let submitted=null;
  const dialog='.im-ui-chat-modal-container';
  const visible=el=>el.getClientRects().length&&!el.closest('[hidden],[aria-hidden="true"],[inert]')&&
    getComputedStyle(el).display!=="none"&&getComputedStyle(el).visibility!=="hidden";
  const visibleIn=(root,selector)=>Array.from(root.querySelectorAll(selector)).filter(visible);
  const raw=el=>String(el?.value??el?.innerText??el?.textContent??"").trim();
  const enterHint=el=>/按\s*(?:Enter|回车)\s*键?发送/i.test([
    el.getAttribute("placeholder"),el.getAttribute("data-placeholder"),el.getAttribute("aria-placeholder")
  ].filter(Boolean).join(" "));
  function chatInputs(panel){
    return visibleIn(panel,'textarea,input[type="text"],[contenteditable="true"]').filter(el=>
      el.closest(".ant-im-input,.im-ui-textarea")||enterHint(el));
  }
  const sendButtons=panel=>visibleIn(panel,'button,[role="button"]').filter(el=>text(el)==="发送");
  function textReceipt(panel,message){
    let status="missing";
    for(const bubble of visibleIn(panel,".im-ui-message-item-send .im-ui-message-item-normal-message-wrapper")){
      if(raw(bubble.firstElementChild)!==message)continue;
      if(visibleIn(bubble,".im-ui-message-item-loadingicon:not(.hide)").length)status="waiting";
      else if(visibleIn(bubble,".im-ui-message-item-failed-icon").length){
        if(status!=="waiting")status="failed";
      }else return "sent";
    }
    return status;
  }
  let follow=null;
  function followPanel(p,job,panel){
    const reason=p.interruption(panel);
    if(reason)return stop(reason);
    if(!p.detail(job))return mismatch;
    if(panel&&visibleIn(document,'[role="dialog"],[aria-modal="true"],.ant-modal,.ant-modal-content,.lp-modal').some(el=>!el.contains(panel)&&!panel.contains(el)))
      return stop("猎聘出现额外弹窗，请核对。");
    return null;
  }
  async function followPage(op,{job,site,message,nonce,deadline},p,verifyInbox){
    if(site!=="liepin"||!nonce||!message?.trim()||message.length>200)return mismatch;
    if(op==="followOpen"){
      if(follow||submitted)return mismatch;
      const reason=p.blocked();
      if(reason)return stop(reason);
      if(!p.detail(job))return {type:"skip",reason:"职位资料未能核对"};
      const existing=visibleIn(document,dialog);
      if(existing.length)return stop("该标签页已有打开的会话。");
      const entry=p.continuedChat(job);
      if(!entry)return {type:"skip",reason:"没有找到「继续聊」入口"};
      follow={job,nonce,message,clicked:false};
      entry.click();
      return {type:"opened"};
    }
    if(!follow||nonce!==follow.nonce||message!==follow.message||(!verifyInbox&&!Duo.same(follow.job,job)))return mismatch;
    const panels=visibleIn(document,dialog);
    if(panels.length>1)return stop("发现多个聊天窗口。");
    const panel=panels[0];
    const warning=verifyInbox?verifyInbox(panel):followPanel(p,job,panel);
    if(warning)return warning;
    if(!panel)return {type:"waiting"};
    if(follow.panel&&follow.panel!==panel)return mismatch;
    const inputs=chatInputs(panel);
    const buttons=sendButtons(panel);
    if(inputs.length!==1||buttons.length>1)return {type:"waiting",reason:"未能识别唯一的聊天输入框"};
    const [input]=inputs;
    const supportsEnter=enterHint(input);
    if(!buttons.length&&!supportsEnter)return {type:"waiting",reason:"未找到文字消息发送入口"};
    const idAttr=panel.getAttribute("data-conversation-id")||panel.getAttribute("data-session-id");
    const conversation=/^[\w:-]{1,150}$/.test(idAttr||"")?idAttr:"";
    if(op==="followResult"){
      if(!follow.clicked||follow.panel!==panel||follow.conversation!==conversation)return mismatch;
      const status=textReceipt(panel,message);
      if(status==="failed")return {type:"failed"};
      return {type:status==="sent"&&!raw(input)?"sent":"waiting"};
    }
    const previous=textReceipt(panel,message);
    if(previous==="sent")return {type:"duplicate",conversation};
    if(previous!=="missing")return {type:"skip",reason:"同样的文字已有待核实记录"};
    if(raw(input))return {type:"skip",reason:"会话里已有草稿"};
    if(!enabled(input)||input.readOnly)return {type:"skip",reason:"会话输入框不可用"};
    if(op==="followInspect"){
      Object.assign(follow,{panel,conversation});
      return {type:"ready",conversation};
    }
    if(op!=="followSend"||follow.clicked||follow.panel!==panel||conversation!==follow.conversation||!Number.isFinite(deadline)||deadline<Date.now())
      return mismatch;
    const setValue=value=>{
      if(input.matches("textarea,input")){
        const proto=input.matches("textarea")?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto,"value").set.call(input,value);
      }else input.textContent=value;
      input.dispatchEvent(new Event("input",{bubbles:true}));
    };
    setValue(message);
    // Synchronous editors already enable their button in the input handler.
    if(!buttons.length||!enabled(buttons[0]))await new Promise(resolve=>setTimeout(resolve,120));
    const after=verifyInbox?verifyInbox(panel):followPanel(p,job,panel);
    const currentButtons=sendButtons(panel);
    const send=currentButtons.length===1&&enabled(currentButtons[0])?currentButtons[0]:null;
    if(after||deadline<Date.now()||!visible(panel)||!enabled(input)||input.readOnly||raw(input)!==message||currentButtons.length>1||(!send&&!supportsEnter)||
        visibleIn(document,dialog).some(el=>el!==panel)||textReceipt(panel,message)!=="missing"){
      if(input.isConnected&&raw(input)===message)setValue("");
      return after||{type:"skip",reason:"发送前会话或按钮状态发生变化"};
    }
    follow.clicked=true;
    if(send)send.click();
    else input.dispatchEvent(new KeyboardEvent("keydown",{bubbles:true,cancelable:true,key:"Enter",code:"Enter",keyCode:13,which:13}));
    return {type:"clicked"};
  }
  const inboxSelector=".im-ui-contact-list-item";
  const selectedContact='[aria-selected=true],[data-selected=true],.active,.selected,.current,.im-ui-contact-list-item-active,.im-ui-contact-list-item-selected';
  function inboxList(){
    const drawers=visibleIn(document,"#im-basic-contact,.ant-im-drawer-content,.ant-im-drawer,.ant-drawer-content,.ant-drawer,[role=dialog]");
    const title=".ant-im-drawer-title,.ant-drawer-title,.im-ui-contact-list-title,h1,h2,h3,[role=heading]";
    const lists=drawers.filter(el=>el.matches("#im-basic-contact")&&el.querySelector(inboxSelector+",.im-ui-contacts-wrap")||
      visibleIn(el,title).some(node=>/^(我的通讯|我的沟通)$/.test(text(node))));
    const inner=lists.filter(el=>!lists.some(other=>other!==el&&el.contains(other)));
    return inner.length===1?inner[0]:null;
  }
  function contactViewport(list){
    // The scroll listener lives on the inner OverlayScrollbars viewport.
    const row=visibleIn(list,inboxSelector)[0];
    const wrap=row?.closest(".im-ui-contacts-wrap")||visibleIn(list,".im-ui-contacts-wrap")[0];
    const viewport="[data-overlayscrollbars-viewport],.os-viewport";
    const inner=row?.closest(viewport)||(wrap&&visibleIn(wrap,viewport)[0]);
    if(inner&&list.contains(inner)&&inner.clientHeight>0)return inner;
    for(let area=row?.parentElement||wrap;area&&list.contains(area);area=area.parentElement){
      if(area.clientHeight>0&&area.scrollHeight>area.clientHeight+2)return area;
    }
    return null;
  }
  const legacyContactLabel=node=>raw(node?.querySelector(".im-ui-contact-title-main"))||
    raw(node?.querySelector(".im-ui-contact-name,.contact-name,.im-ui-contact-title,.contact-title"))||
    raw(node?.querySelector("[class*='contact'] [class*='name'],[title]"));
  function firstVisibleLabel(root,selectors){
    if(!root)return "";
    for(const selector of selectors){
      const label=raw(visibleIn(root,selector)[0]);
      if(label)return label;
    }
    return "";
  }
  // Some versions render the salutation, position and employer in one element.
  const contactName=label=>/^(\p{Script=Han}{1,5}?(?:女士|先生))/u.exec(label)?.[1]||label;
  function contactRef(node){
    let value=node.getAttribute("data-conversation-id")||node.getAttribute("data-session-id");
    if(!value){
      const metadata=node.getAttribute("data-tlg-ext");
      if(metadata&&metadata.length<2048){
        try{value=JSON.parse(decodeURIComponent(metadata)).to_imid;}catch{}
      }
    }
    return /^[\w:-]{1,150}$/.test(String(value??""))?String(value):"";
  }
  async function inboxKey(label){
    const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(label));
    return "inbox-"+Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
  }
  const inboxIdentityCache=new WeakMap();
  async function inboxRows(list,ref){
    const nodes=Array.from(list.querySelectorAll(inboxSelector)).filter(node=>
      (!ref||contactRef(node)===ref)&&visible(node));
    const results=(await Promise.all(nodes.map(async node=>{
      const legacyLabel=legacyContactLabel(node);
      const label=firstVisibleLabel(node,[".im-ui-contact-title-main",".im-ui-contact-name",".contact-name"])||legacyLabel;
      const name=contactName(label);
      const ref=contactRef(node);
      const avatar=node.querySelector("img")?.getAttribute("src")?.split(/[?#]/)[0];
      if(!name||(!ref&&!avatar)||!node.isConnected)return null;
      const cached=inboxIdentityCache.get(node);
      if(cached?.label===label&&cached.legacyLabel===legacyLabel&&cached.ref===ref&&cached.avatar===avatar)return cached;
      // Use the old label in the fallback key so saved messages are still recognized.
      const legacyId=avatar?await inboxKey("contact:"+(legacyLabel||label)+"|"+avatar):"";
      const id=ref?await inboxKey("conversation:"+ref):legacyId;
      const entry={id,legacyId,ref,name,label,legacyLabel,node,avatar};
      inboxIdentityCache.set(node,entry);
      return entry;
    }))).filter(Boolean);
    const counts=new Map();
    for(const entry of results)counts.set(entry.id,(counts.get(entry.id)||0)+1);
    return results.filter(entry=>counts.get(entry.id)===1);
  }
  const inboxHeading=panel=>firstVisibleLabel(panel,[
    "._11156AxA91",".im-ui-chat-name",".im-ui-chat-header-wrap .name",
    ".im-ui-chatwin-title",".im-ui-chat-header-wrap",".ant-im-modal-header"
  ]);
  let inboxTarget=null;
  async function inboxPage(op,args,p){
    const list=inboxList();
    if(op==="inboxProbe"){
      const warning=p.interruption([visibleIn(document,dialog)[0],list],Duo.inboxAllowed(location.href));
      return warning?stop(warning):{type:list?"available":"missing"};
    }
    if(!list)return stop("猎聘历史会话列表已经关闭。");
    const panel=visibleIn(document,dialog)[0];
    const warning=p.interruption([panel,list],Duo.inboxAllowed(location.href));
    if(warning)return stop(warning);
    if(op==="inboxRead"){
      const rows=await inboxRows(list);
      if(visibleIn(list,".im-ui-err-data").length)return stop("猎聘显示会话加载失败，请在「我的通讯」中检查网络或重试。");
      const ended=visibleIn(list,".im-ui-max-contacts").some(el=>!!text(el));
      // The infinite-scroll footer is mounted whenever another page is available.
      const hasMore=!ended&&visibleIn(list,".im-ui-contact-scroll-loading").length>0;
      const loading=!ended&&visibleIn(list,".im-ui-list-loading,.ant-im-spin-spinning").some(el=>
        !el.closest(inboxSelector+",.im-ui-contact-scroll-loading"));
      if(!rows.length&&!loading&&!hasMore&&visibleIn(list,inboxSelector).length)
        return stop("已找到历史会话列表，但无法核对联系人。");
      return {type:"list",loading,hasMore,ended,rows:rows.map(({id,legacyId,ref,name})=>({id,legacyId,ref,name}))};
    }
    if(op==="inboxReset"||op==="inboxNext"||op==="inboxNudge"){
      const area=contactViewport(list);
      if(!area)return {type:"end"};
      const prior=area.scrollTop;
      if(op==="inboxReset")area.scrollTop=0;
      else if(op==="inboxNudge")area.scrollTop=Math.max(0,prior-Math.min(140,area.clientHeight*.5));
      else if(area.querySelector(".im-ui-contact-info")&&visibleIn(area,".im-ui-contact-scroll-loading,.im-ui-max-contacts").length){
        // Liepin's full list keeps all loaded contacts mounted. Only the footer loads more.
        area.scrollTop=area.scrollHeight-area.clientHeight;
      }else area.scrollTop=prior+Math.max(1,Math.floor(area.clientHeight*.8));
      return {type:area.scrollTop===prior?"end":"moved"};
    }
    if(op==="inboxOpen"){
      const rows=await inboxRows(list,args.target?.ref);
      const row=rows.find(item=>item.id===args.target?.id);
      if(!row?.node.isConnected||(!row.ref&&rows.filter(item=>item.name===row.name).length!==1))return {type:"skip",reason:"无法唯一识别会话"};
      const selected=row.node.matches(selectedContact);
      if(Duo.clean(contactName(inboxHeading(panel)))===Duo.clean(row.name)&&!selected)
        return {type:"skip",reason:"当前聊天与列表会话无法区分"};
      inboxTarget=row;
      follow={nonce:args.nonce,message:args.message,clicked:false};
      row.node.click();
      return {type:"opened"};
    }
    if(!inboxTarget||inboxTarget.id!==args.target?.id||follow?.nonce!==args.nonce)return mismatch;
    const verify=targetPanel=>{
      const warning=p.interruption([targetPanel,list],Duo.inboxAllowed(location.href));
      if(warning)return stop(warning);
      const current=inboxList();
      if(!current||!targetPanel)return follow.panel?mismatch:{type:"waiting",reason:"正在等待猎聘打开聊天窗口"};
      const selected=visibleIn(current,inboxSelector).filter(el=>el.matches(selectedContact));
      const selectedMatches=el=>inboxTarget.ref?contactRef(el)===inboxTarget.ref:
        el===inboxTarget.node&&legacyContactLabel(el)===inboxTarget.legacyLabel;
      const heading=inboxHeading(targetPanel);
      const headingName=contactName(heading);
      const combinedLabel=headingName!==heading||inboxTarget.name!==inboxTarget.label;
      if(Duo.clean(headingName)!==Duo.clean(inboxTarget.name)||
        selected.some(el=>!selectedMatches(el))||(combinedLabel&&selected.length!==1))
        return follow.panel?mismatch:{type:"waiting",reason:"猎聘尚未切换到能核对的目标联系人"};
      if(visibleIn(targetPanel,".ant-im-spin-spinning").length)return {type:"waiting",reason:"猎聘仍在加载聊天记录"};
      if(visibleIn(document,".ant-im-modal-wrap,.ant-modal,.lp-modal").some(el=>!el.contains(targetPanel)&&!targetPanel.contains(el)))
        return stop("猎聘出现额外弹窗，请核对。");
      return null;
    };
    return followPage({inboxInspect:"followInspect",inboxSend:"followSend",inboxResult:"followResult"}[op],args,p,verify);
  }
  // Short-lived notifications can disappear before the next extension poll.
  function watchReceipt(p,attempt){
    if(typeof MutationObserver!=="function")return;
    let last=0;
    const observer=new MutationObserver(()=>{
      if(Date.now()-last<80||p.identify(location.href)!==attempt.job.id)return;
      last=Date.now();
      const reason=attempt.chat?p.chatInterruption():p.interruption();
      if(reason){attempt.warning=reason;observer.disconnect();return;}
      if(!attempt.chat&&!attempt.sent&&p.result(attempt.job).type==="sent")attempt.sent=true;
    });
    observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true});
    setTimeout(()=>observer.disconnect(),20000);
  }
  globalThis.DualPage=(op,{site,job,cfg,date,deadline,nonce,message,target}={})=>{
    const p=Duo.portal(site);
    if(op?.startsWith("inbox")){
      return site==="liepin"&&Duo.inboxAllowed(location.href)?inboxPage(op,{site,message,nonce,deadline,target},p):mismatch;
    }
    if(!p || !Duo.allowed(site,location.href))return mismatch;
    if(op==="list"||op==="scroll"||op==="next"){
      if(!p.isSearch(location.href))return mismatch;
      const reason=p.blocked();
      if(reason)return stop(reason);
      if(op==="scroll"){p.advance();return {type:"scrolled"};}
      if(op==="next"){
        const el=p.next();
        if(!enabled(el))return {type:"end"};
        if(el.href&&!p.isSearch(el.href)&&!el.getAttribute("href")?.startsWith("javascript:"))return {type:"end"};
        if(/投递|申请|聊天|沟通|简历/.test(text(el)))return mismatch;
        el.click();return {type:"next"};
      }
      const jobs=p.list().map(r=>({...r,site})).filter(Duo.valid);
      if(site==="job51")return {type:"list",jobs,...(jobs.length?{empty:false}:p.listState())};
      const empty=!jobs.length && /没有找到[^\n]{0,12}(?:职位|岗位)|暂无[^\n]{0,8}(?:职位|岗位)|没有符合条件|未找到相关|没有搜索到|没有搜到|没有匹配的/.test(document.body.innerText);
      const linkCount=document.querySelectorAll('a[href*="/job/"],a[href*="/a/"]').length;
      return {type:"list",jobs,empty,reason:linkCount?"发现 "+linkCount+" 个职位元素，未能核对职位链接":"页面没有职位链接，请检查登录、页面加载或验证提示"};
    }
    if(job?.site!==site || !Duo.valid(job))return mismatch;
    const receipt=p.isReceipt?.(location.href,job.id);
    if(!receipt&&p.identify(location.href)!==job.id)return mismatch;
    if(op?.startsWith("follow"))return followPage(op,{job,site,message,nonce,deadline},p);
    const canClick=()=>Duo.enabled()&&Duo.day()===date&&Number.isFinite(deadline)&&Date.now()<=deadline&&!!nonce;
    if(op==="chatCheck"){
      if(site!=="liepin"||submitted?.nonce!==nonce||!submitted.chat||!Duo.same(job,submitted.job))return mismatch;
      const warning=submitted.warning||p.chatWarning();
      return warning?stop(warning):{type:"chatClicked"};
    }
    if(op==="result"||op==="confirm"){
      if(!receipt&&(!nonce||submitted?.nonce!==nonce||submitted.chat||!Duo.same(job,submitted.job)))return mismatch;
      if(!receipt&&submitted.warning)return stop(submitted.warning);
      const outcome=p.result(job);
      if(outcome.type==="sent")return {type:"sent"};
      if(outcome.type==="blocked")return stop(outcome.reason||"请在平台核对页面提示。");
      if(!receipt&&submitted.sent&&outcome.type==="waiting")return {type:"sent"};
      if(receipt)return {type:"waiting"};
      if(outcome.type!=="confirm")return {type:"waiting"};
      if(op==="result")return {type:"confirm"};
      if(!canClick()||submitted.confirmed||!Duo.unchanged(job,submitted.job)||!enabled(outcome.button))
        return stop("不能确认本次投递，请在网站核实。");
      if(!/^(?:确认|确定|投递|申请|发送求职申请|确认投递|确认申请|投递简历|立即投递|确定投递|确定申请|申请职位|投简历)$/.test(text(outcome.button)))
        return stop("确认按钮语义不明确。");
      submitted.confirmed=true;
      outcome.button.click();
      return {type:"confirmed"};
    }
    if(receipt||submitted)return mismatch;
    const reason=p.blocked();
    if(reason)return stop(reason);
    const info=p.detail(job);
    if(!info){
      if(op!=="inspect")return {type:"noClick"};
      const expired=document.querySelector('.job-empty,.job-invalid,.job-offline,.job-expired');
      if(expired?.getClientRects().length&&/已下线|已关闭|已过期|停止招聘|审核中/.test(expired.innerText))return {type:"expired"};
      const title=document.querySelector('h1,.name-box .name,.job-title,.job-name');
      const desc=document.querySelector('.job_msg,.job-description,.job-intro-container,.job-intro,.job-desc');
      return {type:"waiting",reason:!title?"详情页未显示职位标题":!desc?"未找到职位描述":"详情与列表的职位名或公司未能对应"};
    }
    const current={...info.job,site};
    if(!Duo.valid(current)||!Duo.same(job,current))return {type:op==="inspect"?"changed":"noClick"};
    if(info.applied)return {type:op==="inspect"?"old":"noClick",job:current};
    if(op==="inspect")return {type:info.button&&current.description?.trim()?"ready":info.chat?"chatOnly":"partial",job:current};
    if(op==="chat"){
      if(site!=="liepin"||!canClick()||!cfg?.chat||!cfg.sites.includes(site)||info.button||!enabled(info.chat)||text(info.chat)!=="聊一聊"||
        !Duo.unchanged(job,current)||!current.description?.trim()||Duo.assess(current,cfg).status!=="match"||p.result(job).type!=="waiting")return {type:"noClick"};
      submitted={job:current,nonce,chat:true};
      watchReceipt(p,submitted);
      info.chat.click();
      return {type:"chatClicked"};
    }
    if(op!=="apply"||!canClick() || !cfg.sites.includes(site) || !Duo.unchanged(job,current) ||
        !current.description?.trim() || Duo.assess(current,cfg).status!=="match" || !enabled(info.button))
      return {type:"noClick"};
    const label=text(info.button);
    if(!/^(?:申请职位|投简历|申请该职位|投递简历|立即投递(?:简历)?|立即申请(?:该职位)?|立刻申请|马上申请|投递职位|申请该岗位|投递|投递该职位|简历投递|申请)$/.test(label))return {type:"noClick"};
    if(info.button.href&&/^https?:/.test(info.button.href)&&!Duo.allowed(site,info.button.href))return {type:"noClick"};
    const prior=p.result(job);
    if(prior.type!=="waiting")return {type:"noClick"};
    submitted={job:current,nonce,confirmed:false};
    watchReceipt(p,submitted);
    info.button.click();
    return {type:"clicked"};
  };
})();
