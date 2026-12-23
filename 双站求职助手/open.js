importScripts("core.js");

chrome.action.onClicked.addListener(async tab=>{
  if(!Number.isInteger(tab?.id)||tab.id<1||!Duo.inboxAllowed(tab.url)){
    await chrome.runtime.openOptionsPage();
    return;
  }
  // The toolbar click grants temporary access to this tab. Pass only its ID.
  const url=chrome.runtime.getURL("index.html")+"#follow-tab="+tab.id;
  await chrome.tabs.create({url,windowId:tab.windowId,active:true});
});
