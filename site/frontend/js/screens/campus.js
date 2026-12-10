// 캠퍼스 탭: 지도·길찾기 + 캠퍼스 가이드 + 교내 시설 연락처
// (교내 건물 좌표·셔틀 데이터는 아직 없다)

import { CONTACTS, D, SOURCES } from '../content.js';
import { $, esc } from '../dom.js';
import { T, pick } from '../i18n.js';
import { busPanelHtml, mountBus } from './bus.js';
import { renderMapPanel } from './campus-map.js';
import { contactCard } from './contacts.js';
import { guideItem } from './home.js';

const CAMPUS_PLACES = ['place.kangnam', 'place.oia', 'place.dorm1', 'place.dorm2', 'place.shalom', 'place.shimjeon_cafe', 'place.shalom_gs', 'place.kb_kangnam', 'place.print', 'place.rights', 'place.access'];

export function renderCampus(){
  var map = SOURCES['map'];
  var guides = D.guides.filter(function(g){ return g.category === '캠퍼스'; });
  renderMapPanel();
  $('#campusExtra').innerHTML = busPanelHtml() +
    '<h2 class="sec">' + T('캠퍼스 가이드', 'Campus guides') + '</h2><ul class="qlist">' + guides.map(function(g){ return guideItem(g, false); }).join('') + '</ul>' +
    '<h2 class="sec">' + T('교내 시설·부서', 'On-campus places & offices') + '</h2>' +
    '<p class="srcnote" style="margin:0">' + T('교내 건물·출입구 좌표는 아직 조사 전이라 지도에 핀으로 표시하지 못해요. 건물 위치는 공식 캠퍼스맵을 함께 보세요.', 'Building and entrance coordinates are not surveyed yet, so they are not pinned. Use the official campus map for buildings.') + '</p>' +
    (map ? '<a class="btn ghost sm" href="' + esc(map.url) + '" target="_blank" rel="noopener">' + esc(pick(map, 'title')) + ' ↗</a>' : '') +
    CAMPUS_PLACES.map(function(id){ return CONTACTS[id]; }).filter(Boolean).map(contactCard).join('');
  mountBus();
}
