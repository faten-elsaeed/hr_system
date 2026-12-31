/* الاتصال بالخادم وإجبار تغيير كلمة المرور المؤقتة وسجل التدقيق المحلي — جزء من تقسيم app.js دون تغيير سلوك؛ ترتيب التحميل في index.html مهم */
"use strict";
async function api(action,payload={}){
 if(!apiMode())throw new Error("demo");
 const res=await fetch(window.HR_CONFIG.API_URL,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({action,token:state.token,...payload})});
 const out=await res.json();if(!out.ok){const msg=out.error||"تعذر الاتصال بالخادم";if(action!=="changePassword"&&action!=="logout"&&action!=="login"&&/يجب تغيير كلمة المرور المؤقتة/.test(msg))showChangePassword(state.user);throw new Error(msg)}return out.data;
}
function mustChangeFlag(v){return v===true||["نعم","true","1","yes"].includes(String(v==null?"":v).trim().toLowerCase())}
function showChangePassword(user){
 if(user)state.user=user;
 $("#loginView").classList.add("hidden");$("#appView").classList.add("hidden");$("#changePassView").classList.remove("hidden");
 const f=$("#cpCurrent");if(f)f.focus();
}
function audit(action,entity,id,details){if(apiMode())return;(state.data.audit=state.data.audit||[]).unshift({id:uid("aud"),created_at:new Date().toLocaleString("ar-SA-u-nu-latn"),username:state.user?.username||"",action,entity,entity_id:id,details});saveDemo()}

