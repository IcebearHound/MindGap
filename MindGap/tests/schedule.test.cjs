const test = require('node:test');
const assert = require('node:assert/strict');
process.env.TZ = 'Asia/Shanghai';
globalThis.window = {};
require('../schedule.js');
const {parse, exportEvents} = window.MGSchedule;
const now = new Date('2026-12-25T00:00:00+08:00');
const item = {
  id: 'e1', title: '复习分组查询', kind: '复习', course: '数据库',
  date: '2026-12-26', time: '19:00', end: '19:30', location: '图书馆', detail: '区分行数和不同值的数量。'
};

test('TimeScheduler group export contains both linked and standalone events', () => {
  const extra = {...item, id: 'e2', course: '', time: '22:20', end: '00:20', endDate: '2026-12-27'};
  const json = exportEvents([extra, item], '周末计划', now);
  const raw = JSON.parse(json);
  assert.equal(raw.version, '1.0.0');
  assert.equal(raw.eventGroup.name, '周末计划');
  assert.deepEqual(raw.eventGroup.eventIds, ['e2']);
  assert.deepEqual(raw.eventGroup.eventChainIds, [raw.events[1].chainId]);
  assert.equal(raw.eventChains[0].name, '数据库');
  assert.equal(raw.events[1].startTime, '2026-12-26T11:00:00.000Z');
  assert.deepEqual(parse(json, now), [item, extra]);
});

test('v1 full backup: local date, course grouping, lab/report, exam, homework and completion', () => {
  const at = (id, typeId, properties) => ({
    id, typeId, properties, chainId: 'c1', name: id,
    startTime: '2026-12-25T23:30:00Z', endTime: '2026-12-26T08:20:00+08:00'
  });
  const archive = {
    version: 1, groups: [], eventTypes: [{id: 'oral', category: 'exam'}], eventChains: [{id: 'c1', name: '高数'}],
    events: [
      at('高数', 'type-course', {地点: 'A 101'}), at('口试', 'oral', {}),
      at('实验三', 'type-lab', {}), at('报告', 'type-lab-report', {taskContent: '提交表格'}),
      at('习题', 'type-homework', {completed: 'true'}), at('不用交', 'type-homework', {taskSkipOverride: 'skip'})
    ]
  };
  const result = parse('\uFEFF' + JSON.stringify(archive), now);
  assert.deepEqual(result.map(e => e.kind), ['课程', '考试', '实验', '实验', '其他']);
  assert.deepEqual(result[0], {id:'高数', title:'高数', kind:'课程', date:'2026-12-26', time:'07:30', end:'08:20', course:'高数', location:'A 101', detail:''});
  assert.equal(result[3].taskKind, '实验报告');
  assert.equal(result[3].detail, '提交表格');
  assert.equal(result[4].completed, true);
  assert.deepEqual(parse(exportEvents(result, '高数', now), now), result);
});

test('bad imports and incomplete exports cannot silently replace or alter dates', () => {
  assert.throws(() => parse('{'), /无法读取/);
  assert.throws(() => parse('{"events":[]}'), /格式/);
  assert.throws(() => exportEvents([]), /至少/);
  assert.throws(() => exportEvents([item, item]), /重复/);
  assert.throws(() => exportEvents([{...item, end: '12:00'}]), /晚于/);
  assert.throws(() => exportEvents([{...item, date: '2027-02-29'}]), /无效/);
});
