(() => {
  'use strict';
  const names={job51:"前程无忧",liepin:"猎聘"};
  const sites=Object.keys(names);
  const cities=["上海","杭州","苏州"];
  const roles={ai:"AI应用开发",agent:"Agent开发",llm:"大模型应用开发"};
  const defaults={sites,limits:{job51:150,liepin:150},cities:cities.join(","),dirs:Object.keys(roles),minK:0,years:4,degree:"本科",depth:60,exclude:"",cross:true,expand:true,chat:true};
  const clean=s=>String(s??"").normalize("NFKC").toLowerCase().replace(/\s+/g,"");
  const day=(now=Date.now())=>new Date(now+28800000).toISOString().slice(0,10);
  const enabled=()=>day()>="2026-12-14";
  const portal=site=>site==="job51"?globalThis.Job51:site==="liepin"?globalThis.Liepin:null;
  const key=job=>job.site+"/"+job.id;
  function allowed(site,url){
    try {
      const u=new URL(url);
      return u.protocol==="https:" && !u.username && !u.password && !u.port &&
       (site==="liepin"?u.hostname==="www.liepin.com":site==="job51"&&["we.51job.com","jobs.51job.com"].includes(u.hostname));
    }catch{return false;}
  }
  const inboxHosts=Object.freeze(["www.liepin.com","c.liepin.com"]);
  function inboxAllowed(url){
    try{
      const u=new URL(url);
      return u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&inboxHosts.includes(u.hostname);
    }catch{return false;}
  }
  function valid(job){
    return !!job?.id && typeof job.id==="string" && allowed(job.site,job.url) && portal(job.site)?.identify(job.url)===job.id;
  }
  function publicURL(job){
    if(!valid(job))return "";
    const u=new URL(job.url);
    return portal(job.site).identify(u.origin+u.pathname)===job.id?u.origin+u.pathname:"";
  }
  function queries(cfg,site){
    const selected=cfg.cities.split(",").filter(c=>cities.includes(c));
    const dirs=cfg.dirs.filter(d=>Object.hasOwn(roles,d));
    const aliases={ai:"AI开发工程师",agent:"智能体开发",llm:"LLM应用开发"};
    const words=dirs.map(d=>roles[d]);
    if(cfg.expand){
      words.push(...dirs.map(d=>aliases[d]));
      if(dirs.includes("ai")||dirs.includes("llm"))words.push("RAG开发");
    }
    return words.flatMap((_,i)=>selected.map((city,j)=>{
      const word=words[(i+j)%words.length];
      const url=portal(site).search(city,word);
      if(!allowed(site,url)||!portal(site).isSearch(url))throw Error("无法识别本站的搜索网址。");
      return {site,city,word,url};
    }));
  }
  const normalize=job=>({...job,
    city:String(job.city||"").trim().replace(/^[【\[（(]|[】\]）)]$/g,"").replace(/^工作地点[：:\s]*/,"").replace(/^(浙江|江苏)[·\s-]/,""),
    education:String(job.education||"").trim().replace(/^(?:学历要求[：:\s]*)/,""),
    experience:String(job.experience||"").trim().replace(/^(?:工作年限|工作经验要求)[：:\s]*/,"").replace(/^(?:无工作经验要求|不要求经验|工作经验不限|经验不限|无经验要求)$/,"经验不限")
  });
  function assess(input,cfg){
    const job=normalize(input);
    const result=JobFit.evaluate(job,cfg);
    if(!job.city||!job.experience||!job.education){
      if(result.status==="review" && result.dir && job.title && job.company)result.inspect=true;
    }
    return result;
  }
  const fingerprint=j=>[j.company,j.title,normalize(j).city.replace(/^.*?省[·•\s-]*/,"").split(/[·•\s-]/)[0].replace(/市$/,"")].map(clean).join("|");
  const same=(a,b)=>a?.site===b?.site && a.id===b.id && clean(a.title)===clean(b.title) && clean(a.company)===clean(b.company);
  const unchanged=(a,b)=>same(a,b)&&["city","experience","education","salary","description"].every(k=>clean(a[k])===clean(b[k]));
  function ledger(db){
    let log=new Map();
    async function reload(){
      const rows=await db.all();
      if(!Array.isArray(rows) || rows.some(row=>!sites.includes(row?.site)||!row?.id||!row.date||!["unknown","sent","chat"].includes(row.status)))
        throw Error("本机记录异常，已停用自动投递。");
      log=new Map(rows.map(row=>[key(row),{...row,sign:fingerprint(row)}]));
    }
    const read=()=>[...log.values()].sort((a,b)=>b.at-a.at);
    const today=(site,date=day())=>[...log.values()].filter(r=>r.site===site && r.date===date);
    function duplicate(job,cfg){
      if(log.has(key(job)))return "本站已尝试过这个职位";
      const sign=fingerprint(job),date=day();
      for(const item of log.values()){
        if(item.date===date && (item.site===job.site || cfg.cross&&item.status!=="chat") && item.sign===sign)
          return names[item.site]+"今天已处理同公司同城同名职位";
      }
      return "";
    }
    async function reserve(job,cfg,date,action="apply"){
      if(!enabled()||date!==day())throw Error("当前日期不允许继续投递。");
      if(!cfg.sites.includes(job.site) || !valid(job) || !job.description?.trim() || assess(job,cfg).status!=="match")
        throw Error("职位未通过最终复核。");
      const limit=cfg.limits[job.site];
      if(!Number.isInteger(limit)||limit<1||limit>150||today(job.site,date).length>=limit)throw Error("已达本站当日上限。");
      if(duplicate(job,cfg))throw Error("已处理过该职位。");
      const {site,id,title,company,city,experience,education,salary}=job;
      const fit=assess(job,cfg);
      const row={site,id,title,company,city,experience,education,salary,date,reason:fit.reason,skills:fit.skills,at:Date.now(),status:"unknown",url:publicURL(job),sign:fingerprint(job)};
      row.action=action;
      await db.add(row);
      log.set(key(row),row);
      return row;
    }
    async function finish(row,outcome,receipt){
      if(log.get(key(row))?.status!=="unknown")throw Error("请核对投递记录。");
      if(outcome==="sent"||outcome==="chat"&&row.site==="liepin"||outcome==="unknown"&&receipt){
        const done={...row,status:outcome};
        if(receipt)done.receipt=receipt;
        await db.put(done);
        log.set(key(row),done);
      }else if(outcome==="noClick"){
        await db.remove(row);
        log.delete(key(row));
      }
    }
    return {reload,read,today,duplicate,reserve,finish};
  }
  async function database(name="role-desk-log"){
    const db=await new Promise((ok,fail)=>{
      const req=indexedDB.open(name,1);
      req.onupgradeneeded=()=>req.result.createObjectStore("applications",{keyPath:["site","id"]});
      req.onsuccess=()=>ok(req.result);
      req.onerror=()=>fail(req.error);
      req.onblocked=()=>fail(Error("本机记录被占用，请关闭其他工作台后重试。"));
    });
    function transact(mode,fn){
      return new Promise((ok,fail)=>{
        const tx=db.transaction("applications",mode);
        const op=fn(tx.objectStore("applications"));
        tx.oncomplete=()=>ok(op.result);
        tx.onabort=()=>fail(tx.error || Error("无法保存本机记录。"));
      });
    }
    return {all:()=>transact("readonly",s=>s.getAll()),add:r=>transact("readwrite",s=>s.add(r)),put:r=>transact("readwrite",s=>s.put(r)),remove:r=>transact("readwrite",s=>s.delete([r.site,r.id]))};
  }
  globalThis.Duo=Object.freeze({names,sites,cities,roles,defaults,day,enabled,portal,key,allowed,inboxHosts,inboxAllowed,valid,publicURL,queries,assess,same,unchanged,ledger,database,clean});
})();
