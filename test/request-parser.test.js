import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REQUEST_EXAMPLE, parseRequest } from '../worker/discord/request-parser.js';

const NOW = { day: '2026-06-15', minute: 720 };
const parse = (changes = {}) => {
  const { login, range, duration, date } = {
    login: 'studentlogin', range: '4:00pm -> 5:00pm', duration: '1hr', date: '30 jun 2026', ...changes
  };
  return parseRequest([login, range, duration, date].join('\n'), NOW);
};

test('the example shown to students is itself valid', () => {
  assert.deepEqual(parseRequest(REQUEST_EXAMPLE.replace('yourlogin', 'studentlogin'), NOW), {
    login: 'studentlogin', day: '2026-12-30', start: 960, end: 1020
  });
});

test('a greeting line, blank lines and Windows line endings are ignored', () => {
  const text = 'Hello <@123>\r\nstudentlogin\r\n\r\n4pm -> 5pm\r\n1hr\r\n2026-06-30\r\n';
  assert.equal(parseRequest(text, NOW).day, '2026-06-30');
});

test('a request must have exactly four lines', () => {
  for (const text of ['', 'studentlogin', `${REQUEST_EXAMPLE}\nextra`]) {
    assert.match(parseRequest(text, NOW).error, /Write four lines/);
  }
});

test('times can be written on a 12-hour or 24-hour clock', () => {
  const ranges = {
    '4pm -> 5pm': [960, 1020],
    '16:00 – 17:00': [960, 1020],
    '16:00 - 17:00': [960, 1020],
    '12am → 1am': [0, 60],
    '12pm -> 1pm': [720, 780],
    '23:00 -> 24:00': [1380, 1440]
  };
  for (const [range, expected] of Object.entries(ranges)) {
    const { start, end } = parse({ range });
    assert.deepEqual([start, end], expected, range);
  }
});

test('impossible, reversed or uneven times are rejected', () => {
  for (const range of ['25:00 -> 26:00', '13pm -> 2pm', '24:15 -> 24:30', '5pm -> 4pm', '4:05pm -> 5:05pm', '4pm']) {
    assert.match(parse({ range }).error, /steps of 15 minutes/, range);
  }
});

test('dates accept ISO days, month names and an omitted year', () => {
  for (const date of ['2026-07-01', '1 jul 2026', '1 July 2026', '01 jul']) {
    assert.equal(parse({ date }).day, '2026-07-01', date);
  }
});

test('a date without a year means its next occurrence', () => {
  assert.equal(parse({ date: '14 jun' }).day, '2027-06-14');
});

test('dates that do not exist are rejected', () => {
  for (const date of ['31 jun 2026', '2026-02-30', '1 foo 2026', 'tomorrow']) {
    assert.match(parse({ date }).error, /could not read the date/, date);
  }
});

test('today and past days cannot be requested', () => {
  for (const date of ['15 jun 2026', '14 jun 2026']) {
    assert.match(parse({ date }).error, /at least a day/, date);
  }
});

test('the duration can be written in hours, minutes or both', () => {
  const durations = { '1h 30m': '4pm -> 5:30pm', '90 min': '4pm -> 5:30pm', '2 hours': '4pm -> 6pm' };
  for (const [duration, range] of Object.entries(durations)) {
    assert.equal(parse({ duration, range }).error, undefined, duration);
  }
});

test('a duration that differs from the range is rejected', () => {
  for (const duration of ['30 min', 'one hour', '1.5h']) {
    assert.match(parse({ duration }).error, /duration/, duration);
  }
});

test('the login must look like an Intra login', () => {
  for (const login of ['Student', 'x', '1337', 'two words', '<@123>']) {
    assert.match(parse({ login }).error, /login/, login);
  }
});
