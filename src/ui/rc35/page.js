import {mount35} from './open.js';
const host=document.getElementById('study');
const dispose=mount35(window,host);
window.addEventListener('pagehide',e=>{if(!e.persisted)dispose();});
