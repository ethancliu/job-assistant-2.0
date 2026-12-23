/* Liepin's desktop job list and individual application page. Does not send requests or click. */
(() => {
  "use strict";
  const origin = "https://www.liepin.com";
  const codes = {上海:"020",杭州:"070020",苏州:"060080"};
  const cities = {上海:"sh",杭州:"hz",苏州:"suzhou"};
  const parse = value => {
    try {
      const url = new URL(value);
      return url.origin === origin && !url.username && !url.password ? url : null;
    } catch { return null; }
  };
  const identify = url => parse(url)?.pathname.match(/^\/(?:job|a)\/(\d{1,18})\.shtml$/)?.[1] || "";
  const companyId = url => parse(url)?.pathname.match(/^\/company\/(\d{1,18})\/?$/)?.[1] || "";
  const isSearch = url => /^(?:\/city-[a-z0-9-]+)?\/zhaopin\/?$/i.test(parse(url)?.pathname || "");
  function search(city,keyword) {
    if (!Object.hasOwn(codes,city) || !keyword?.trim()) return "";
    const url=new URL("/city-"+cities[city]+"/zhaopin/",origin);
    url.searchParams.set("key",keyword.trim());
    url.searchParams.set("dqs",codes[city]);
    return url.href;
  }
  const compact = s => String(s || "").replace(/[\u200b-\u200d\ufeff]/g,"").replace(/\s+/g," ").trim();
  const key = s => compact(s).normalize("NFKC").replace(/\s+/g,"").toLowerCase();
  const text = el => compact(el?.innerText ?? el?.textContent);
  const visible = el => {
    if (!el || !document.contains(el) || el.closest('[hidden],[inert],[aria-hidden="true"]') || !el.getClientRects().length) return false;
    if (el.checkVisibility) return el.checkVisibility({opacityProperty:true,visibilityProperty:true});
    const style=getComputedStyle(el);
    return style.visibility!=="hidden" && style.display!=="none" && style.opacity!=="0";
  };
  const query = (root,sel) => root ? [...root.querySelectorAll(sel)].filter(visible) : [];
  const active = el => visible(el) && !el.closest(':disabled,[disabled],[aria-disabled="true"],.disabled,.is-disabled,.ant-pagination-disabled,[class*="btn-disabled"],[class*="pagination-disabled"],[class*="btn-loading"]') &&
    getComputedStyle(el).pointerEvents!=="none";
  const alerts = '.ant-message-notice,.ant-notification-notice,.ant-im-message-notice,.ant-im-notification-notice,[role="alert"],.toast,.toast-content,.message-error,.error-page,.el-message,.lp-message-notice,.ant-message-error';
  const dialogs = '[role="dialog"],[aria-modal="true"],dialog[open],.ant-modal,.ant-modal-content,.lp-modal,.modal,.modal-content,.dialog,.dialog-content,.popup,.popup-content,.dialog-container,.lp-dialog,.lp-modal-content,[class*="modal-wrap"],[class*="dialog-wrap"]';
  const chatSurfaces=()=>query(document,'.im-ui-chat-modal-container,#im-basic-contact,.im-ui-contact-list-wrapper');
  const chatSections='.im-ui-basic-chat-wrapper,.im-ui-chat-list,.im-ui-message-list-wrapper,.im-ui-contact-list-wrapper,.im-ui-contacts-wrap';
  const unrelated = '.job-list-item,.job-card-pc-container,.job-card,.job-recommend,.similar-job,[class*="recommend-job"],[class*="similar-job"],.job-intro,.job-description,.job-desc,.content-word,footer,nav,' + dialogs;
  const cardCSS = '.jobDetailBox,.job-detail-box,.job-card-pc-container,.job-list-item,.job-card,.job-item,.sojob-item';
  const nextStyle = '[class*="pagination-next"],.pager-next,.pagination .next,[aria-label="下一页"],[title="下一页"],a[rel="next"]';
  const nextCSS = nextStyle+',.pagination a,.pagination button,.ant-pagination a,.ant-pagination button';
  const titleCSS = '.job-title,.job-name,.job-title-box .ellipsis-1,.job-title-box [title],.job-name-box,.job-item-title,.title-box .name,.ellipsis-1,h3,h2';
  const companyCSS = '.companyName,.jobCompanyInfoBox .companyName,.company-card .content .name,.company-name,.com-name,.company-title,.comp-name,.company-info .name,.company-box .name,.company-info .ellipsis-1,.company-intro .name,.company .name,a[href*="/company/"] .ellipsis-1,a[href*="/company/"]';
  const companyName = el => {
    if (!el) return "";
    if (el.matches('a[href*="/company/"]')) {
      // The public listing sometimes makes the entire employer column one link.
      const leaf = query(el,"div,span,h3,strong").find(child=>!child.childElementCount && text(child));
      if (leaf) return text(leaf);
    }
    const lines = String(el.innerText || el.textContent || "").trim().split(/\n+/);
    return compact(lines[0] || el.getAttribute("title"));
  };
  const ready = (root,...selectors) => {
    for(const sel of selectors) {
      const item=query(root,sel).find(el=>text(el));
      if(item) return text(item);
    }
    return "";
  };
  const expPattern=/(?:经验不限|不限经验|工作年限不限|无需经验|应届毕业生|应届生|应届|在校生|(?:\d{1,2}\s*年?\s*[-—~～至]\s*)?\d{1,2}\s*年(?:及以上|以上|以内|及以下|以下|\+)?)/;
  const eduPattern=/(?:学历不限|不限学历|(?:统招|全日制)?(?:本科|硕士|博士|研究生|大专|专科|高中|中专|初中)(?:及以上|以上|及以下|以下)?)/;
  const salaryPattern=/(?:薪资面议|面议|\d+(?:[.]\d+)?(?:[kK千万元]?\s*[-—~至]\s*\d+(?:[.]\d+)?)?\s*[kK千万元](?:\/(?:月|天|日|年))?(?:[·•×*]\d+薪)?)/;
  const stripCity=s=>compact(s).replace(/^[\[【〖]\s*|\s*[\]】〗]$/g,"").replace(/\s*[-·]\s*/g,"-");
  const part=(s,re)=>s.match(re)?.[0]||"";
  function fields(root) {
    const tags=query(root,'.job-labels-box span,.job-labels span,.job-label,.job-tag,.job-qualifications span,.job-properties span,.job-tag-list li,.labels span,.tags span,.job-info span,.job-requirements span,.job-detail-info span,.job-meta span,.job-dq,a[data-nick="job-detail-job-info"] > div:last-child span').map(text).filter(t=>t.length && t.length<=55);
    const raw=compact((root.innerText || root.textContent || "").slice(0,900));
    const attributes=ready(root,'.job-properties,.job-qualifications,.job-meta,.job-detail-info') || raw;
    const area=ready(root,'.job-dq-box .ellipsis-1,.jobTitleBox span.ellipsis-1,.job-properties > span:first-child','.job-dq,.job-area,.job-location,.job-city,.job-address,.dq,.city-name,.location-name,.work-place') ||
      [...raw.matchAll(/[【〖\[]\s*([^】〗\]]{2,36})\s*[】〗\]]/g)].at(-1)?.[1] ||
      attributes.match(/(?:^|[^\u4e00-\u9fa5])((?:上海|杭州|苏州)(?:市)?(?:[-·][\u4e00-\u9fa5]{1,8})?)(?=\s|$|经验|\d+年)/)?.[1] || "";
    const experience=part(ready(root,'.job-experience,.experience,.work-year,.job-year') || tags.find(s=>expPattern.test(s)) || attributes,expPattern);
    const education=part(ready(root,'.job-education,.education,.degree,.job-degree') || tags.find(s=>eduPattern.test(s)) || attributes,eduPattern);
    const salary=part(ready(root,'.job-salary,.salary,.salary-text,.job-pay') || raw,salaryPattern);
    return {city:stripCity(area),experience,education,salary,tags:[...new Set(tags)].join(" ")};
  }
  function list() {
    if(!isSearch(location.href)) return [];
    const jobs=new Map();
    for (const link of query(document,'a[href*="/job/"],a[href*="/a/"]')) {
      const id=identify(link.href);
      if(!id || jobs.has(id) || link.closest(dialogs+',.job-recommend,.similar-job,.recommend-job,footer')) continue;
      let card=link.closest(cardCSS) || link.closest('[class*="job-list"] > div,[class*="job-list"] > li');
      if(!card && link.matches('[data-nick="job-detail-job-info"]'))card=link.parentElement;
      if(!card) continue;
      // Some designs wrap only the left column in a card, with the employer in its parent.
      if(!ready(card,companyCSS) && card.closest(".job-list-item")) card=card.closest(".job-list-item");
      const ids = new Set(query(card,'a[href*="/job/"],a[href*="/a/"]').map(a=>identify(a.href)).filter(Boolean));
      if(ids.size!==1) continue;
      const title=compact(ready(link,'.jobTitleBox > .ellipsis-1,.job-title-box > .ellipsis-1',titleCSS) || ready(card,'.job-title,.job-name,.job-title-box .ellipsis-1,h3') || link.getAttribute('title') || text(link)).split(/[【〖\[]\s*(?:上海|杭州|苏州|北京|广州|深圳)(?:[-·市\]】〗]|\s)/)[0].trim();
      const companyEl=query(card,companyCSS).find(el=>!el.matches('a[href*="/company/"]')) || query(card,'a[href*="/company/"]').at(0);
      const company=companyName(companyEl);
      if(!title || title.length>120) continue;
      const meta=fields(link);
      const fallback=fields(card);
      for(const name of ["city","experience","education","salary"]) if(!meta[name]) meta[name]=fallback[name];
      meta.tags=fallback.tags+(meta.experience==="应届"?" 应届生":"");
      const employerId=companyId(companyEl?.closest('a[href*="/company/"]')?.href);
      jobs.set(id,{id,url:link.href,title,company,employerId,...meta,description:""});
    }
    return [...jobs.values()];
  }
  const matchesURL=job=>job && job.id && identify(location.href)===job.id && identify(job.url)===job.id && parse(location.href).pathname===parse(job.url).pathname;
  const normTitle=(s)=>key(s.replace(salaryPattern,''));
  function findHeader(job) {
    if(!matchesURL(job) || !job.title || !job.company) return null;
    const outside=el=>!el.closest(unrelated+',.love-job-container,.recommend-company-container,.job-list-box,.jobDetailBox');
    const headings=query(document,'h1,.job-name,.job-title,.job-title-box .name,.job-item-title,.job-detail-header .name,.job-title-box .ellipsis-1,.job-header .name,.job-info-title,.job-apply .name,.job-title-box .title,.job-name-box .name').filter(outside);
    let title = query(document,'.job-apply-content .name-box .name').find(el=>outside(el)&&key(text(el))===key(job.title)) || headings.find(el=>normTitle(text(el))===key(job.title));
    if(!title) title=query(document,"span,h2,h3,b,strong,div").find(el=>el.childElementCount===0 && outside(el) && key(text(el))===key(job.title));
    if(!title) return null;
    // Only use the public JobPosting belonging to this exact path and visible job title.
    let org;
    for(const node of document.querySelectorAll('script[type="application/ld+json"]')){
      try{
        const post=JSON.parse(node.textContent);
        if(post?.["@type"]==="JobPosting"&&parse(post.url)?.pathname===location.pathname&&key(post.title)===key(job.title)){
          org=post.hiringOrganization;break;
        }
      }catch{}
    }
    const siteId=companyId(org?.sameAs);
    if(job.employerId && siteId && siteId!==job.employerId)return null;
    const names=query(document,companyCSS).filter(outside).map(companyName);
    const verifiedOrg=org&&(key(org.name)===key(job.company) || Boolean(siteId&&job.employerId===siteId&&names.some(n=>key(n)===key(org.name))));
    if(!verifiedOrg&&!names.some(s=>key(s)===key(job.company))) {
      if(names.length) return null;
      const employer=query(document,"span,h2,h3,b,strong,div,a").find(el=>el.childElementCount===0 && outside(el) && key(text(el))===key(job.company));
      if(!employer) return null;
    }
    const primary=title.closest(".job-apply-container");
    if(primary?.querySelector(".job-properties")&&primary.querySelector(".job-apply-operate"))return primary;
    let fallback=null;
    for(let el=title.parentElement;el && el!==document.body;el=el.parentElement) {
      if (el.querySelector('.job-intro,.job-description,.job-desc,.content-word,'+cardCSS) || text(el).length>750) break;
      const hasMeta=expPattern.test(text(el))||eduPattern.test(text(el));
      if(hasMeta)fallback=el;
      if(hasMeta && actions(el).length)return el;
    }
    return fallback;
  }
  function description() {
    const primary=ready(document,'.job-intro-container [data-selector="job-intro-content"]','.job-intro-container .paragraph dd');
    if(primary)return primary.slice(0,16000);
    const items=query(document,'.job-intro .content,.job-description .content,.job-desc .content,.content-word,.job-intro .text,.job-detail-content .job-desc,.job-description,.job-intro,.job-desc,.job-duty,.job-info-content,.job-detail .describtion,[class*="job-describtion"]')
      .filter(el=>!el.closest(cardCSS+','+dialogs) && !el.querySelector(cardCSS));
    let body=items.map(text).find(t=>t.length>=8);
    if(!body){
      const title=query(document,"h2,h3,h4,dt,div,span,p").find(el=>/^(职位介绍|职位描述|工作职责|岗位职责)$/.test(text(el))&&!el.closest(cardCSS+','+dialogs));
      if(title){
        const next=title.nextElementSibling || title.parentElement?.nextElementSibling;
        if(visible(next) && !next.querySelector(cardCSS)) body=text(next);
      }
    }
    return compact(body).replace(/^职位(?:介绍|描述)\s*/,"").slice(0,16000);
  }
  const controls='a,button,[role="button"],.btn-minor,span[class*="btn"],div[class*="btn"]';
  const appliedText=/^(?:已投递(?:简历|该职位)?|简历已投递|简历投递成功|投递成功|已申请(?:该?职位)?)(?:[,。]?查看(?:投递|申请)?(?:记录|进度))?$/;
  const submitText=/^(?:投简历|投递简历|立即投递|申请职位)$/;
  const inline = el => {
    const href=el.closest('a[href]')?.getAttribute('href')?.trim();
    return !el.closest('[target="_blank"],[download],form') && (!href || href==="#" || /^javascript:(?:void\s*(?:\(0\)|0))?;?$/i.test(href));
  };
  function actions(root) {
    const items=query(root,controls).filter(el=>!el.closest(unrelated) && (appliedText.test(key(text(el)))||submitText.test(key(text(el)))));
    return items.filter(el=>!items.some(parent=>parent!==el && parent.contains(el)));
  }
  function detail(expected) {
    const head=findHeader(expected);
    if(!head) return null;
    const body=description();
    if(!body) return null;
    const current=fields(head);
    const job={...expected,description:body,tags:[...new Set([expected.tags,current.tags].filter(Boolean))].join(" ")};
    for(const k of ["city","experience","education","salary"]) if(current[k]) job[k]=current[k];
    const options=actions(head);
    const applied=options.some(el=>appliedText.test(key(text(el))));
    const candidate=options.length===1 ? options[0] : null;
    const button=!applied && candidate && active(candidate) && inline(candidate) && !blocked() ? candidate : null;
    const chats=query(head,'.job-apply-operate .apply-box [data-selector="chat-chat"],.job-apply button,.job-apply .btn-main,.job-apply-operate .apply-box .btn-main')
      .filter(el=>active(el)&&inline(el)&&!el.closest(unrelated)&&key(text(el))==="聊一聊");
    const chat=!options.length && chats.length===1 && !blocked() ? chats[0] : null;
    return {job,button,applied,chat};
  }
  function continuedChat(job){
    const head=findHeader(job);
    const entries=query(head,'.job-apply-operate .apply-box [data-selector="chat-chat"],.job-apply button,.job-apply .btn-main,.job-apply-operate .apply-box .btn-main')
      .filter(el=>active(el)&&inline(el)&&!el.closest(unrelated)&&/^(继续聊|继续沟通)$/.test(key(text(el))));
    return entries.length===1?entries[0]:null;
  }
  function notices(ignoredPanel){
    const ignored=(Array.isArray(ignoredPanel)?ignoredPanel:[ignoredPanel]).filter(Boolean);
    return query(document,alerts+','+dialogs).filter(node=>!ignored.some(panel=>{
      if(node.matches(alerts))return false;
      return node===panel||node.contains(panel)||(panel.contains(node)&&!!node.querySelector(chatSections));
    }));
  }
  function interruption(ignoredPanel,onAllowedPage=!!parse(location.href)) {
    if(!onAllowedPage || /\/(?:login|signin|verify|captcha|security)(?:[/.]|$)/i.test(location.pathname) ||
      /安全验证|身份验证|访问异常|访问过于频繁|登录猎聘|猎聘登录/.test(document.title))return "猎聘要求登录或验证";
    if(query(document,'.login-dialog,.login-modal,.login-form,.sign-in-dialog,.verify-dialog,.captcha-dialog,[class*="geetest_panel"],iframe[src*="captcha"],iframe[src*="/login"]').length)return "请在猎聘完成登录或验证";
    for(const node of notices(ignoredPanel)){
      const prompt=text(node);
      const body=key(prompt);
      if(/频繁|验证|登录|受限|失败|已达|上限|次数不足|额度|余额|不足|暂不能|异常|已关闭|已下线|已结束|暂无法|操作限制|请重试|稍后再试|无法投递|已停止|不可投递|不允许/.test(body)) return "猎聘网页提示 · "+prompt.slice(0,120);
      if(/付费|购买|充值|开通|会员|升级|需完善|完善简历|选[择取]简历|附件简历|上传简历|回答|答题|同意协议|阅读并同意|授权|外部网站|跳转/.test(body)) return "猎聘需要人工确认简历、授权或其他操作";
    }
    return "";
  }
  function blocked(){
    return interruption() || (query(document,dialogs+','+alerts).length?"请先处理猎聘网页提示":"");
  }
  const chatInterruption=()=>interruption(chatSurfaces());
  function chatWarning(){
    const panes=chatSurfaces();
    const warning=interruption(panes);
    if(warning)return warning;
    const panels=notices(panes);
    if(!panels.length)return "";
    const outer=panels.filter(el=>!panels.some(other=>other!==el&&other.contains(el)));
    const pane=outer[0];
    if(outer.length===1&&!query(document,alerts).length&&
       !/简历|附件|扫码|确认|同意|授权|付费|绑定|手机号码/.test(key(text(pane)))&&
       query(pane,'textarea,[contenteditable="true"]').length===1&&
       query(pane,'button,[role="button"]').some(el=>key(text(el))==="发送"))return "";
    return "请先处理猎聘网页提示";
  }
  function result(job) {
    const stop=reason=>({type:"blocked",reason});
    const problem=interruption();
    if(problem) return stop(problem);
    if(!matchesURL(job))return stop("猎聘页面已切换，无法确认投递结果");
    const modals=query(document,dialogs+','+alerts);
    const outer=modals.filter(el=>!modals.some(p=>p!==el&&p.contains(el)));
    if(outer.length>1) return stop("猎聘出现多个提示，请手动核实");
    if(outer.length===1) {
      const modal=outer[0];
      const body=key(text(modal));
      if(/^(?:(?:您的?)?简历)?(?:已成功投递|投递成功|申请成功|已投递)(?:[！!。，,\s]|$)/.test(body) &&
         !/未成功|失败|尚未|未投递/.test(body)) return {type:"sent"};
      if(!findHeader(job) || !body.includes(key(job.title)) || !body.includes(key(job.company)) ||
        !/默认在线简历|当前在线简历/.test(body) || !/投递|投简历/.test(body) ||
        /批量|一键|其他职位|其它职位|同时|勾选|推荐|切换|修改|调整|选择|附件|多个|额外|自动关注|订阅|同意|授权|隐私|公开/.test(body) ||
        modal.querySelector('input,select,textarea,[role="listbox"],[role="checkbox"],[role="radio"],[contenteditable="true"],iframe'))
          return stop("猎聘弹窗需要人工处理");
      const confirms=query(modal,'button,a,[role="button"]').filter(el=>active(el) && inline(el) && /^(?:确认投递|确定投递)$/.test(key(text(el))));
      return confirms.length===1?{type:"confirm",button:confirms[0]}:stop("无法确认唯一的单职位投递按钮");
    }
    const head=findHeader(job);
    return head && actions(head).some(el=>appliedText.test(key(text(el)))) ? {type:"sent"} : {type:"waiting"};
  }
  function advance() {
    if(!isSearch(location.href) || blocked())return false;
    const target=document.scrollingElement || document.documentElement;
    if(!target || target.scrollHeight<=target.clientHeight+target.scrollTop+1)return false;
    target.scrollTo({top:target.scrollHeight,behavior:"instant"});
    return true;
  }
  function next() {
    if(!isSearch(location.href) || blocked()) return null;
    for(const node of query(document,nextCSS)) {
      if(!active(node) || !node.matches(nextStyle) && !/^下一页$/.test(key(text(node))))continue;
      const control=node.matches("a,button,[role=button]")?node:query(node,"a,button,[role=button]")[0] || node;
      if(!active(control) || control.closest('[target="_blank"],form,'+cardCSS))continue;
      const href=control.getAttribute("href");
      if(href && !inline(control) && !isSearch(control.href))continue;
      return control;
    }
    return null;
  }
  globalThis.Liepin=Object.freeze({key:"liepin",name:"猎聘",search,isSearch,identify,list,detail,blocked,chatWarning,chatInterruption,interruption,continuedChat,result,advance,next});
})();
