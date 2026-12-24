import {createProductBook,extractProductModel} from '../../ui/indexNativePersistence.js';
import {createRc31Model} from './model.js';
import {frameHash} from './analysis.js';
import {rc31Csv,RC31_VERSION} from './workflow.js';
import {detailFiles} from './rc34Files.js';
import {intervalCsv} from './stabilityReview.js';
import {reviewCsv,storyCsv} from './openItems.js';

export function rc31Book(options={},hash,version=RC31_VERSION){
 const model=createRc31Model(options);
 const book=createProductBook(model,{fixtureVersion:version,title:version===RC31_VERSION?'3층 RC 탄성설계 검증':'3층 RC 추가 상세 후보 · 검토용'});
 const source=frameHash(model);
 if(hash&&source!==hash||source!==frameHash(extractProductModel(JSON.stringify(book))))
  throw Error('RC31_BOOK_IDENTITY');
 return book;
}

export function rc31Files(packet,study,detail){
 const selected=packet[packet.selected];
 return [
  ['before-book.json',()=>JSON.stringify(rc31Book(packet.initial,packet.before.sourceHash))],
  ['selected-book.json',()=>JSON.stringify(rc31Book(packet.selected==='trial'?packet.proposed:packet.initial,selected.sourceHash))],
  ['before-checks.csv',()=>rc31Csv(packet.before)],['selected-checks.csv',()=>rc31Csv(selected)],
  ['ground-review.json',()=>JSON.stringify(selected.footingReview,null,2)],
  ['review.json',()=>JSON.stringify(packet)],
  ['stability-intervals.csv',()=>intervalCsv(packet.before,selected)],
  ...(study?[
   ['first-order.json',()=>JSON.stringify(study)],
   ['first-order-before.csv',()=>rc31Csv(study.before)],
   ['first-order-trial.csv',()=>rc31Csv(study.trial)],
   ['storey-stability.csv',()=>storyCsv(study)],
   ['first-order-ground.json',()=>JSON.stringify(study[packet.selected].footingReview,null,2)],
   ['review-causes.csv',()=>reviewCsv(packet,study)]
  ]:[]),...detailFiles(detail,rc31Book)
 ];
}
