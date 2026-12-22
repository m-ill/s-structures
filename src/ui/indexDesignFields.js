// Keep the original controls and listeners when grouping optional design tools.
export function arrangePracticalFields(doc, section) {
  if (!section.querySelectorAll || !doc.defaultView || !section.before) return;
  const style = doc.createElement('style');
  style.textContent = `
    #ssDesignReview #ssPracticalDesign{min-width:0;overflow-wrap:anywhere}
    #ssDesignReview #ssPracticalDesign [hidden]{display:none!important}
    #ssDesignReview #ssPracticalDesign label{
      gap:5px;min-width:min(180px,100%);max-width:100%;width:min(245px,100%);margin:5px 8px 5px 0!important;
      box-sizing:border-box;vertical-align:bottom;color:#304e65;font-size:13px;line-height:1.4
    }
    #ssDesignReview #ssPracticalDesign label:has(>input[type=checkbox]){
      min-width:0;width:auto;flex-direction:row;align-items:center
    }
    #ssDesignReview #ssPracticalDesign label.ss-field-wide{width:min(450px,100%)}
    #ssDesignReview #ssPracticalDesign label.ss-field-full{width:100%}
    #ssDesignReview #ssPracticalDesign label>:is(input:not([type=checkbox]),select,textarea){min-width:0;width:100%;box-sizing:border-box}
    #ssDesignReview #ssPracticalDesign label>select:empty{display:none}
    #ssDesignReview #ssPracticalDesign label>select:not(:empty)+small{display:none}
    #ssDesignReview #ssPracticalDesign label>select:empty+small{
      background:#f1f5f9;color:#47617b;border:1px dashed #b5c8d9;padding:6px 8px;border-radius:6px;font-size:12px
    }
    #ssDesignReview #ssPracticalDesign details:not([class]){margin:10px 0}
    #ssDesignReview #ssPracticalDesign summary{cursor:pointer;font-weight:600;color:#00467f;overflow-wrap:anywhere}
    #ssDesignReview #ssPracticalDesign :is(pre,textarea){max-width:100%;box-sizing:border-box}
    #ssDesignReview #ssPracticalDesign textarea{min-height:76px;resize:vertical}
    #ssDesignReview #ssPracticalDesign button{margin:5px 6px 5px 0;max-width:100%;white-space:normal;vertical-align:bottom}
    #ssDesignReview #ssPracticalDesign p:empty,#ssDesignReview #ssPracticalDesign pre:empty{display:none}
    #ssDesignReview #ssPracticalDesign p:not(:empty){margin:8px 0}
    #ssDesignReview #ssPracticalDesign p[role=status]:not(:empty){background:#eef5fb;border-left:3px solid #1481b5;padding:8px 12px;line-height:1.5}
    #ssDesignReview #ssPracticalDesign p[role=status].is-error{background:#fff3eb;border-color:#ad4b10;color:#8e3d0d}
    #ssDesignReview #ssPracticalCheckResults{max-width:100%;min-width:0;overflow-x:auto;scroll-margin:8px;container:practical-results / inline-size}
    #ssDesignReview #ssPracticalCheckResults table{width:100%;min-width:680px;border-collapse:collapse;overflow-wrap:anywhere}
    #ssDesignReview #ssPracticalCheckResults :is(th,td){padding:7px;border-bottom:1px solid #d7e5f1;text-align:left;vertical-align:top}
    #ssDesignReview #ssPracticalCheckResults th{background:#edf4fa}
    #ssDesignReview #ssPracticalCheckResults :is([data-status=FAILED],[data-status=NG]){color:#a42820;font-weight:700}
    #ssDesignReview #ssPracticalCheckResults [data-status=NOT_CHECKED]{color:#86490c;font-weight:700}
    #ssDesignReview #ssPracticalCheckResults [data-status=N_A]{color:#54677a}
    #ssDesignReview #ssPracticalCheckResults [data-status=OK]{color:#185c41;font-weight:700}
    #ssDesignReview #ssPracticalCheckResults [data-ss-detail-row]{background:#f2f7fd}
    #ssDesignReview #ssPracticalCheckResults:empty::before{
      content:"저장된 상세 검토를 불러오거나 완료한 해석 기록으로 상세 검토를 실행하세요.";
      display:block;padding:10px 0;color:#49637a;font-size:13px
    }
    @container practical-results (max-width:829px){
      #ssDesignReview #ssPracticalCheckResults .ss-practical-checks{display:block;min-width:0;max-width:100%}
      #ssDesignReview .ss-practical-checks tr:first-child{position:absolute;clip-path:inset(100%);width:1px;height:1px;overflow:hidden}
      #ssDesignReview .ss-practical-checks tr:not(:first-child){
        display:block;border:1px solid #c9d8e6;border-radius:6px;margin:8px 0;padding:4px 10px;background:#fff
      }
      #ssDesignReview #ssPracticalCheckResults .ss-practical-checks td[data-caption]{
        display:grid;align-items:start;grid-template-columns:72px minmax(0,1fr);gap:6px;line-height:1.5
      }
      #ssDesignReview #ssPracticalCheckResults .ss-practical-checks td:empty{display:none}
      #ssDesignReview .ss-practical-checks td[data-caption]::before{content:attr(data-caption);font-weight:600;color:#35597b}
      #ssDesignReview .ss-practical-checks td:first-child{font-weight:700}
      #ssDesignReview .ss-practical-checks td :is(pre,button){grid-column:2;min-width:0}
    }
    @media(max-width:630px){
      #ssDesignReview #ssPracticalDesign label{width:100%;margin-right:0!important}
      #ssDesignReview #ssPracticalDesign .ss-ux-task{padding:8px;margin:10px 0}
    }
  `;
  section.appendChild(style);
  const emptyHints = {
    '저장된 상세 검토': '목록을 새로고침해 검토 기록을 선택하세요.',
    'RC 반복해석 조합': '적용 조건을 만족하는 조합이 없습니다.',
    '원본 모델 RC 하중조합': '사용할 하중 조합이 없습니다.',
    '배근 후보 선택': '탐색이 완료되면 후보를 선택할 수 있습니다.',
    '보관된 출력 파일': '보관된 파일이 없습니다.',
  };
  const wide = new Set(['RC 반복해석 강성 방식', '저장된 RC 반복해석', '저장된 상세 검토', '보관된 출력 파일']);
  const fields = section.querySelectorAll('input,select,textarea');
  for (const [index, field] of fields.entries()) {
    const name = field.getAttribute('aria-label');
    // Existing implicit labels can be absent from field.labels before the dialog is mounted.
    if (!name || field.closest('label') || field.labels?.length) continue;
    const previous = field.previousElementSibling;
    if (previous?.tagName === 'LABEL' && !previous.htmlFor && !previous.querySelector('input,select,textarea')) {
      // The shared work window moves these advanced inputs together with their labels.
      field.id ||= 'ss-practical-field-' + index;
      previous.htmlFor = field.id;
      continue;
    }
    const label = doc.createElement('label');
    label.textContent = name;
    field.before(label);
    label.appendChild(field);
    if (field.tagName === 'TEXTAREA' || name === '배근 후보 선택') label.className = 'ss-field-full';
    else if (wide.has(name)) label.className = 'ss-field-wide';
    if (field.tagName === 'SELECT') {
      const hint = doc.createElement('small');
      hint.textContent = emptyHints[name] || '선택 가능한 항목이 없습니다.';
      label.appendChild(hint);
    }
  }
}
