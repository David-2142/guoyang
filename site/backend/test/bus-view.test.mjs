import { test } from 'node:test';
import assert from 'node:assert/strict';
import { busSections, groupOf, matchRoute, soonest, sortArrivals, toggleFav } from '../../frontend/js/bus-view.js';

const bus = (route, minutes) => ({ route, destination: 'x', first: minutes == null ? null : { minutes, stopsAway: 1 }, second: null });
const arrivals = [bus('5005', 9), bus('5000', 3), bus('10', 1), bus('8852', 20), bus('9241', 5), bus('N1', null), bus('5001A', 2)];
const groups = [
  { id: 'seoul_station', name_ko: '서울역', routes: ['5000', '5005', '5005(거점)'] },
  { id: 'sinnonhyeon', name_ko: '신논현역', routes: ['5001A', '5001B'] },
  { id: 'suwon_station', name_ko: '수원역', routes: ['10'] },
  { id: 'gimpo_airport', name_ko: '김포공항', routes: ['8165'] },
  { id: 'incheon_airport', name_ko: '인천공항', routes: ['8852'], guide_id: 'arrival.airport' },
];

test('sortArrivals: soonest first, no-info last, ties by route number', () => {
  assert.deepEqual(sortArrivals(arrivals).map((a) => a.route), ['10', '5001A', '5000', '9241', '5005', '8852', 'N1']);
  assert.deepEqual(sortArrivals([bus('66-4', 4), bus('10', 4), bus('5600', 4)]).map((a) => a.route), ['10', '66-4', '5600']);
});

test('busSections: groups in file order, empty groups dropped, the rest under others', () => {
  const s = busSections(arrivals, groups, [], '');
  assert.deepEqual(s.map((x) => x.kind === 'group' ? x.group.id : x.kind), ['seoul_station', 'sinnonhyeon', 'suwon_station', 'incheon_airport', 'others']);
  assert.deepEqual(s[0].items.map((a) => a.route), ['5000', '5005']);
  assert.deepEqual(s.at(-1).items.map((a) => a.route), ['9241', 'N1']);
});

test('busSections: favorites come first and stay in their group; favorites not at this stop are hidden', () => {
  const s = busSections(arrivals, groups, ['5005', '9241', '7000'], '');
  assert.equal(s[0].kind, 'fav');
  assert.deepEqual(s[0].items.map((a) => a.route), ['9241', '5005']);
  assert.ok(s.find((x) => x.group?.id === 'seoul_station').items.some((a) => a.route === '5005'));
  assert.deepEqual(busSections(arrivals, groups, ['7000'], '')[0].kind, 'group');
});

test('busSections: a route in two groups shows in both', () => {
  const two = [...groups, { id: 'gangnam', name_ko: '강남', routes: ['5000'] }];
  const s = busSections(arrivals, two, [], '');
  assert.equal(s.filter((x) => x.items.some((a) => a.route === '5000')).length, 2);
});

test('search: partial, case- and space-insensitive, ignores groups', () => {
  assert.equal(matchRoute('5001A', ' 50 01a '), true);
  assert.equal(matchRoute('N1', 'n'), true);
  assert.equal(matchRoute('10', '5'), false);
  const s = busSections(arrivals, groups, ['10'], '500');
  assert.equal(s.length, 1);
  assert.equal(s[0].kind, 'search');
  assert.deepEqual(s[0].items.map((a) => a.route), ['5001A', '5000', '5005']);
  assert.deepEqual(busSections(arrivals, groups, [], 'zzz'), [{ kind: 'search', items: [] }]);
});

test('soonest, groupOf, toggleFav', () => {
  assert.deepEqual(soonest(arrivals, 3).map((a) => a.route), ['10', '5001A', '5000']);
  assert.equal(soonest([bus('N1', null)]).length, 0);
  assert.equal(groupOf(5005, groups).id, 'seoul_station');
  assert.equal(groupOf('9241', groups), null);
  assert.deepEqual(toggleFav(['10'], '5000'), ['10', '5000']);
  assert.deepEqual(toggleFav(['10', '5000'], 10), ['5000']);
});
