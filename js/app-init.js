/* العرض الرئيسي وتسجيل الدخول والخروج واستعادة الجلسة وربط الأحداث — جزء من تقسيم app.js دون تغيير سلوك؛ ترتيب التحميل في index.html مهم */
"use strict";
function render(){
 if(!canModule(state.module))state.module="dashboard";
 renderNav();const m=MODULES[state.module];$("#pageTitle").textContent=m.icon+" "+m.title;document.title=m.title+" | شؤون العاملين | مدارس أجيال الحديثة الأهلية";$("#printTitle").textContent=m.title;$("#printDate").textContent=new Date().toLocaleDateString("ar-SA-u-ca-gregory-nu-latn",{weekday:"long",year:"numeric",month:"long",day:"numeric"});
 $("#pageSub").textContent=state.module==="dashboard"?"نظرة سريعة على العاملين والتنبيهات والرواتب":state.module==="reports"?"تقارير وحاسبات التأمينات ونهاية الخدمة والإضافي":state.module==="about"?"فاتن للحلول البرمجية · إدارة وتصميم وبرمجة: المهندسة فاتن السعيد البيلي":state.module==="users"?"إضافة المستخدمين والأدوار والصلاحيات التفصيلية ونطاق الفرع والقسم":state.module==="whatsapp"?"قوالب جاهزة وروابط واتساب للعاملين مع سجل إرسال يدوي":state.module==="my_account"?"كل بياناتك وعقودك ورواتبك وعهدك وطلباتك في مكان واحد":state.module==="mailbox"?"بريد داخلي بين الإدارة والموظفين مع الرد وحالة القراءة":state.module==="custody"?"سجل العهد المسلمة لكل موظف والإقرار والإرجاع":"بحث وإضافة وتعديل وتصدير وطباعة";
 if(state.module==="dashboard")renderDashboard();else if(state.module==="reports")renderReports();else if(state.module==="about")renderAbout();else if(state.module==="users")renderUsers();else if(state.module==="whatsapp")renderWhatsApp();else if(state.module==="my_account")renderMyAccount();else if(state.module==="mailbox")renderMailbox();else renderList(state.module);
}
async function enterApp(user,data){
 state.user=user;if(data)state.data=data;
 $("#loginView").classList.add("hidden");$("#changePassView").classList.add("hidden");$("#appView").classList.remove("hidden");
 $("#demoBox").classList.toggle("hidden",apiMode());render();
}
$("#loginForm").onsubmit=async e=>{
 e.preventDefault();$("#loginError").textContent="";
 const username=$("#loginUser").value.trim(),password=$("#loginPass").value,btn=$("#loginForm button[type=submit], #loginForm button"),oldText=btn?btn.textContent:"";
 if(btn){btn.disabled=true;btn.textContent="جارٍ تسجيل الدخول…"}
 try{
  if(apiMode()){const out=await api("login",{username,password});state.token=out.token;localStorage.setItem("hr_token",out.token);localStorage.setItem("hr_user",JSON.stringify(out.user));if(mustChangeFlag(out.must_change_password)||mustChangeFlag(out.user&&out.user.must_change_password)){showChangePassword(out.user);return}const hasData=out.data&&Object.keys(out.data).length;const _b=hasData?null:await api("bootstrap");const data=hasData?out.data:((_b&&_b.data)||_b||{});await enterApp(out.user,data)}
  else if(demoMode()){const data=loadDemo(),normId=s=>String(s||"").replace(/[٠-٩]/g,d=>"٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[^0-9a-zA-Z_.-]/g,"").replace(/^(?:\+?966|00966)/,"0"),user=(data.users||[]).find(u=>{if(u.status!=="نشط")return false;const emp=(data.employees||[]).find(e=>e.id===u.employee_id)||{};return [u.username,emp.national_id,emp.mobile].some(v=>v&&(String(v).toLowerCase()===username.toLowerCase()||normId(v)===normId(username)))});if(!user||password!==(user.demo_password||"demo123"))throw new Error("بيانات الدخول التجريبية غير صحيحة");user.last_login_at=new Date().toLocaleString("ar-SA-u-nu-latn");state.data=data;saveDemo(data);await enterApp(user,data)}
  else throw new Error("النظام غير مربوط بالخادم، راجع مدير النظام")
 }catch(err){$("#loginError").textContent=err.message}
 finally{if(btn){btn.disabled=false;btn.textContent=oldText}}
};
async function doLogout(){try{if(apiMode())await api("logout")}catch(e){}state.token="";localStorage.removeItem("hr_token");localStorage.removeItem("hr_user");sessionStorage.removeItem("hr_token");location.reload()}
$("#logoutBtn").onclick=doLogout;
$("#cpLogoutBtn").onclick=doLogout;
$("#changePassForm").onsubmit=async e=>{
 e.preventDefault();$("#cpError").textContent="";
 const current=$("#cpCurrent").value,newPass=$("#cpNew").value,confirm=$("#cpConfirm").value,btn=$("#changePassForm button[type=submit]"),oldText=btn?btn.textContent:"";
 if(newPass.length<6){$("#cpError").textContent="كلمة المرور الجديدة 6 حروف على الأقل";return}
 if(newPass!==confirm){$("#cpError").textContent="تأكيد كلمة المرور غير مطابق للجديدة";return}
 if(newPass===current){$("#cpError").textContent="كلمة المرور الجديدة يجب أن تختلف عن المؤقتة";return}
 if(btn){btn.disabled=true;btn.textContent="جارٍ التغيير…"}
 try{
  await api("changePassword",{currentPassword:current,newPassword:newPass});
  if(state.user){state.user={...state.user,must_change_password:false};localStorage.setItem("hr_user",JSON.stringify(state.user))}
  $("#cpCurrent").value="";$("#cpNew").value="";$("#cpConfirm").value="";
  let data={};try{const boot=await api("bootstrap");data=(boot&&boot.data&&typeof boot.data==="object")?boot.data:(boot||{})}catch(err){if(typeof toast==="function")toast("تم تغيير كلمة المرور، وتعذر تحميل البيانات مؤقتًا — حدّث الصفحة")}
  await enterApp(state.user,data);
 }catch(err){$("#cpError").textContent=err.message}
 finally{if(btn){btn.disabled=false;btn.textContent=oldText}}
};
$("#menuBtn").onclick=()=>{const open=$("#sidebar").classList.toggle("open");$("#menuBtn").setAttribute("aria-expanded",String(open))};document.addEventListener("keydown",e=>{if(e.key==="Escape"){closeModal();$("#drawer").classList.add("hidden");$("#sidebar").classList.remove("open");$("#menuBtn").setAttribute("aria-expanded","false")}});
$("#modalClose").onclick=closeModal;$("#modal").onclick=e=>{if(e.target.id==="modal")closeModal()};
$("#drawerClose").onclick=()=>$("#drawer").classList.add("hidden");$("#drawer").onclick=e=>{if(e.target.id==="drawer")$("#drawer").classList.add("hidden")};
$("#printBtn").onclick=()=>{const m=MODULES[state.module];$("#printTitle").textContent=m.title;$("#printDate").textContent=new Date().toLocaleDateString("ar-SA-u-ca-gregory-nu-latn",{weekday:"long",year:"numeric",month:"long",day:"numeric"});window.print()};
$("#alertsBtn").onclick=()=>{state.module="alerts";render()};
$("#importFile").onchange=e=>{if(e.target.files[0])importFile(e.target.files[0]);e.target.value=""};
if(demoMode()){$("#demoBox").innerHTML="<b>وضع تجريبي ببيانات وهمية</b><span>admin / hr / payroll / manager / viewer — كلمة المرور: demo123</span>"}else if(!apiMode()){$("#demoBox").innerHTML="<b>النظام غير مربوط بالخادم</b><span>راجع مدير النظام قبل تسجيل الدخول.</span>"}

// استعادة الجلسة عند فتح/تنشيط الصفحة — مرنة ضد أخطاء الشبكة/الخادم المؤقتة
(async()=>{if(!apiMode()||!state.token)return;
 const saved=(()=>{try{return JSON.parse(localStorage.getItem("hr_user")||"null")}catch(e){return null}})();
 if(saved&&mustChangeFlag(saved.must_change_password)){showChangePassword(saved);return}
 // إظهار التطبيق فورًا بالمستخدم المحفوظ، والبيانات تُحمّل في الخلفية
 if(saved){try{await enterApp(saved,state.data&&Object.keys(state.data).length?state.data:{})}catch(e){console.warn("restore render",e)}}
 const isSessionError=e=>/انتهت الجلسة|المستخدم غير نشط|session|unauthorized/i.test(String(e&&e.message||e||""));
 for(let attempt=0;attempt<3;attempt++){
  try{
   const boot=await api("bootstrap");
   // تطبيع شكل الرد: {data:{...},user} أو {...collections} أو {data:{...}}
   const data=(boot&&boot.data&&typeof boot.data==="object")?boot.data:(boot&&typeof boot==="object"?boot:{});
   const user=(boot&&boot.user)||saved;
   if(!user)throw new Error("session");
   localStorage.setItem("hr_user",JSON.stringify(user));
   await enterApp(user,data);
   return;
  }catch(e){
   if(isSessionError(e)){state.token="";localStorage.removeItem("hr_token");localStorage.removeItem("hr_user");sessionStorage.removeItem("hr_token");location.reload();return}
   console.warn("bootstrap attempt",attempt+1,e);
   if(attempt<2)await new Promise(r=>setTimeout(r,1500*(attempt+1)));
  }
 }
 // خطأ مؤقت: نبقي التوكن والتطبيق ظاهرًا، والمحاولة التالية عند التنشيط
 if(saved&&typeof toast==="function")toast("تعذر تحميل البيانات مؤقتًا، جلستك محفوظة — حدّث الصفحة للمحاولة");
})();
