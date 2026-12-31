// حول النظام.
import { $ } from "../ui/dom.js?v=19";
import { icon } from "../ui/icons.js?v=19";

export function renderAbout(){
 $("#content").innerHTML=`<div class="grid two about-grid">
  <section class="card about-card"><div class="about-icon">${icon("building",30)}</div><h3>فاتن للحلول البرمجية</h3><p class="about-name">المهندسة فاتن السعيد البيلي</p><p class="about-name-en" dir="ltr">Faten Software Solutions</p><p class="muted">الإدارة والتصميم والبرمجة.</p></section>
  <section class="card about-card"><div class="about-icon">${icon("laptop",30)}</div><h3>تصميم وبرمجة</h3><p class="about-name">المهندسة فاتن السعيد البيلي</p><p class="about-name-en" dir="ltr">Eng. Faten Elsaid Elbeyaly</p><p class="muted">مهندسة برمجيات Flutter، ومديرة فاتن للحلول البرمجية.</p><p class="about-name-en" dir="ltr">Faten Software Solutions</p></section>
 </div>
 <section class="card about-system"><h3>نظام شؤون العاملين</h3><p>نظام ويب لمدارس أجيال الحديثة الأهلية في المدينة المنورة — «صناعة التميز» — لإدارة ملفات العاملين والعقود والإقامات والتأمينات والحضور والإجازات والرواتب والتقارير بصلاحيات وسجل تدقيق.</p></section>`;
}

