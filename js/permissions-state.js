/* حالة التطبيق وفحص صلاحيات المستخدم — جزء من تقسيم app.js دون تغيير سلوك؛ ترتيب التحميل في index.html مهم */
"use strict";
function parsePerms(v){if(!v)return null;if(typeof v==="object")return v;try{const o=JSON.parse(v);return o&&typeof o==="object"?o:null}catch(e){return null}}
function defaultPerms(role){const o={};(ROLE_MODULES[role]||[]).forEach(m=>{if(m!=="dashboard"&&m!=="about")o[m]=(role==="viewer"||role==="employee"||m==="audit")?"view":"edit"});return o}
function userPerms(u=state.user){if(!u)return{};if(u.role==="admin"){const o={};PERM_MODULES.forEach(m=>o[m]="edit");return o}return parsePerms(u.permissions)||defaultPerms(u.role)}
let state={user:null,module:"dashboard",data:{},search:"",statusFilter:"",token:localStorage.getItem("hr_token")||sessionStorage.getItem("hr_token")||""};
const apiMode=()=>Boolean(window.HR_CONFIG?.API_URL);const demoMode=()=>!apiMode()&&window.HR_CONFIG?.DEMO_MODE===true;
function toast(msg){const t=$("#toast");t.textContent=msg;t.classList.remove("hidden");setTimeout(()=>t.classList.add("hidden"),3600)}
function empName(id){const e=(state.data.employees||[]).find(x=>x.id===id);return e?e.name_ar:"—"}
function canEdit(m){if(!state.user)return false;if(state.user.role==="employee")return false;if(state.user.role==="admin")return true;if(m==="users"||m==="audit"||m==="settings")return false;if(m)return userPerms()[m]==="edit";return Object.values(userPerms()).includes("edit")}
function canModule(m){if(!state.user)return false;if(m==="dashboard"||m==="about")return true;if(m==="users")return state.user.role==="admin";if(state.user.role==="admin")return true;return Boolean(userPerms()[m])}

