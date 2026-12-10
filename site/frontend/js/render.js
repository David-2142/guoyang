// 상태가 바뀌면 모든 화면을 다시 그린다 (화면이 작아서 전부 그려도 빠르다)

import { renderMyCard } from './cards.js';
import { renderWord } from './drawer.js';
import { applyStatic } from './i18n.js';
import { renderAdmin } from './screens/admin.js';
import { renderAuth } from './screens/auth.js';
import { renderBus } from './screens/bus.js';
import { renderCampus } from './screens/campus.js';
import { renderQDetail, renderQList, renderNotifs } from './screens/community.js';
import { renderBDetail, renderBList, renderBWrite } from './screens/board.js';
import { renderContacts } from './screens/contacts.js';
import { renderGList, renderGuide } from './screens/guides.js';
import { renderHome } from './screens/home.js';
import { renderMy } from './screens/my.js';
import { renderPrice } from './screens/pricecheck.js';
import { renderShow } from './screens/show.js';

export function render(){
  applyStatic();
  renderAuth(); renderHome(); renderGList(); renderGuide(); renderShow(); renderContacts(); renderMyCard();
  renderCampus(); renderBus(); renderMy(); renderWord();
  renderQList(); renderQDetail(); renderBList(); renderBDetail(); renderBWrite(); renderNotifs(); renderAdmin(); renderPrice();
}
