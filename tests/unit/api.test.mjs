// Unit tests for the server (netlify/functions/api.mjs), written BEFORE handle() was split out (TDD).
// The real storage (Netlify Blobs) is replaced by a MOCK store, so no network or real data is used.
import { test, describe, mock } from "node:test";
import assert from "node:assert/strict";
import {
  handle, studentSeries, simplifyName, findTeacher, TEACHERS, SERIES, CT_NUMBERS,
} from "../../netlify/functions/api.mjs";

// ---------- test helpers ----------
// A fake Netlify Blobs store kept in memory. Every method is a mock.fn spy.
function mockStore() {
  const data = new Map();
  return {
    data,
    set: mock.fn(async (key, value, options = {}) => { data.set(key, { value, metadata: options.metadata }); }),
    get: mock.fn(async (key) => (data.has(key) ? data.get(key).value : null)),
    getMetadata: mock.fn(async (key) => (data.has(key) ? { metadata: data.get(key).metadata } : null)),
    delete: mock.fn(async (key) => { data.delete(key); }),
  };
}

const post = (action, body) => new Request(`https://portal.test/api/${action}`, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});

const pdfBytes = (text = "%PDF-1.4 test") => new TextEncoder().encode(text);

const upload = (bytes, headers = {}) => new Request("https://portal.test/api/upload", {
  method: "POST",
  headers: {
    "content-type": "application/pdf", "x-teacher-name": "Farjana%20Parvin", "x-teacher-id": "10032",
    "x-series": "22", "x-course": "CSE%203201", "x-ct": "1", "x-file-name": "ct1.pdf", ...headers,
  },
  body: bytes,
});

const STUDENT_22 = { roll: "2203001", reg: "543" };
const STUDENT_21 = { roll: "2103001", reg: "343" };
const TEACHER = { name: "Farjana Parvin", id: "10032" };

// ---------- pure rules ----------
describe("student login rule (roll -> registration number)", () => {
  test("the first roll of each series gets the series' first registration number", () => {
    assert.equal(studentSeries("2203001", "543"), "22");
    assert.equal(studentSeries("2103001", "343"), "21");
    assert.equal(studentSeries("2503001", "1143"), "25");
  });

  test("each next roll is one more, up to roll 180", () => {
    assert.equal(studentSeries("2203002", "544"), "22");
    assert.equal(studentSeries("2103180", "522"), "21");
  });

  test("a wrong registration number is refused", () => {
    assert.equal(studentSeries("2203001", "544"), null);
    assert.equal(studentSeries("2203001", "abc"), null);
    assert.equal(studentSeries("2203001", ""), null);
  });

  test("only CSE rolls (03) of series 21-25 with serial 001-180 are accepted", () => {
    assert.equal(studentSeries("2202001", "543"), null);   // another department
    assert.equal(studentSeries("2603001", "1343"), null);  // series 26 does not exist
    assert.equal(studentSeries("2203000", "542"), null);   // serial 000
    assert.equal(studentSeries("2203181", "723"), null);   // serial 181
    assert.equal(studentSeries("220300", "543"), null);    // too short
  });
});

describe("teacher login rule (name + ID)", () => {
  test("47 teachers with IDs 10000-10046 in the official seniority order", () => {
    assert.equal(TEACHERS.length, 47);
    assert.deepEqual(TEACHERS[0], { id: 10000, name: "Dr. Md. Shahid Uz Zaman" });
    assert.equal(TEACHERS[46].id, 10046);
  });

  test("titles, dots, spaces and capital letters do not matter in the name", () => {
    assert.equal(simplifyName("Prof. Dr. Md. Al Mamun"), simplifyName("md al mamun"));
    assert.equal(simplifyName("S.M. Shovan"), simplifyName("SM Shovan"));
  });

  test("the right name with the right ID finds the teacher", () => {
    assert.equal(findTeacher("farjana parvin", "10032").name, "Farjana Parvin");
    assert.equal(findTeacher("Prof Dr Md Al Mamun", 10004).id, 10004);
  });

  test("a wrong ID or an empty name is refused", () => {
    assert.equal(findTeacher("Farjana Parvin", "10031"), undefined);
    assert.equal(findTeacher("", "10032"), null);
  });
});

describe("course list", () => {
  test("every series has five courses with odd numbers 01-09", () => {
    assert.deepEqual(SERIES["22"].courses, ["CSE 3201", "CSE 3203", "CSE 3205", "CSE 3207", "CSE 3209"]);
    assert.equal(SERIES["21"].courses[0], "CSE 4201");
    assert.equal(SERIES["23"].courses[4], "CSE 3109");
    assert.equal(SERIES["24"].courses[0], "CSE 2201");
    assert.equal(SERIES["25"].courses[0], "CSE 1201");
  });

  test("there are four CTs and one extra CT", () => {
    assert.deepEqual(CT_NUMBERS, [1, 2, 3, 4, 5]);
  });
});

// ---------- the request handler, with a mocked store ----------
describe("handle(): logins", () => {
  test("a correct student login returns the series", async () => {
    const response = await handle(post("student-login", STUDENT_22), mockStore());
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { series: "22" });
  });

  test("a wrong student login gets 401 and a clear message", async () => {
    const response = await handle(post("student-login", { roll: "2203001", reg: "1" }), mockStore());
    assert.equal(response.status, 401);
    assert.match((await response.json()).error, /do not match/);
  });

  test("a correct teacher login returns the official name and ID", async () => {
    const response = await handle(post("teacher-login", { name: "farjana parvin", id: "10032" }), mockStore());
    assert.deepEqual(await response.json(), { name: "Farjana Parvin", id: 10032 });
  });

  test("the browser pre-check (OPTIONS) is answered with CORS headers", async () => {
    const response = await handle(new Request("https://portal.test/api/list", { method: "OPTIONS" }), mockStore());
    assert.equal(response.status, 204);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
  });

  test("GET requests, unknown actions and broken JSON are refused", async () => {
    assert.equal((await handle(new Request("https://portal.test/api/list"), mockStore())).status, 404);
    assert.equal((await handle(post("hack", STUDENT_22), mockStore())).status, 404);
    const broken = new Request("https://portal.test/api/list", { method: "POST", body: "{not json" });
    assert.equal((await handle(broken, mockStore())).status, 400);
  });
});

describe("handle(): students only see their own series", () => {
  test("the list shows which of the 5 CTs are uploaded", async () => {
    const store = mockStore();
    await store.set("22/CSE 3201/CT2", pdfBytes(), { metadata: { fileName: "ct2.pdf" } });
    const response = await handle(post("list", { login: STUDENT_22, series: "22", course: "CSE 3201" }), store);
    const { cts } = await response.json();
    assert.deepEqual(cts.map((c) => c.uploaded), [false, true, false, false, false]);
    assert.equal(cts[1].fileName, "ct2.pdf");
    assert.equal(store.getMetadata.mock.callCount(), 5);
  });

  test("another series is refused BEFORE the store is touched", async () => {
    const store = mockStore();
    const response = await handle(post("list", { login: STUDENT_21, series: "22", course: "CSE 3201" }), store);
    assert.equal(response.status, 403);
    assert.equal(store.getMetadata.mock.callCount(), 0);
  });

  test("a student can download an uploaded PDF of their own series", async () => {
    const store = mockStore();
    await store.set("22/CSE 3201/CT1", pdfBytes(), {});
    const response = await handle(post("pdf", { login: STUDENT_22, series: "22", course: "CSE 3201", ct: 1 }), store);
    assert.equal(response.headers.get("content-type"), "application/pdf");
    assert.equal(new TextDecoder().decode(await response.arrayBuffer()), "%PDF-1.4 test");
  });

  test("a PDF that is not uploaded yet gives 404", async () => {
    const response = await handle(post("pdf", { login: STUDENT_22, series: "22", course: "CSE 3201", ct: 3 }), mockStore());
    assert.equal(response.status, 404);
  });

  test("an old login or an unknown course is refused", async () => {
    assert.equal((await handle(post("list", { login: { roll: "2203001", reg: "1" }, series: "22", course: "CSE 3201" }),
      mockStore())).status, 401);
    assert.equal((await handle(post("list", { login: STUDENT_22, series: "22", course: "CSE 9999" }), mockStore())).status, 400);
  });
});

describe("handle(): teachers upload and remove", () => {
  test("a teacher's PDF is stored under series/course/CT with who uploaded it", async () => {
    const store = mockStore();
    const response = await handle(upload(pdfBytes()), store);
    assert.equal(response.status, 200);
    const [key, , options] = store.set.mock.calls[0].arguments;
    assert.equal(key, "22/CSE 3201/CT1");
    assert.equal(options.metadata.teacherName, "Farjana Parvin");
    assert.equal(options.metadata.fileName, "ct1.pdf");
  });

  test("a file that is not a PDF is refused and nothing is stored", async () => {
    const store = mockStore();
    const response = await handle(upload(new TextEncoder().encode("hello")), store);
    assert.equal(response.status, 400);
    assert.equal(store.set.mock.callCount(), 0);
  });

  test("an empty file and a file over 4 MB are refused", async () => {
    assert.equal((await handle(upload(new Uint8Array(0)), mockStore())).status, 400);
    const big = new Uint8Array(4 * 1024 * 1024 + 1);
    big.set(pdfBytes());
    assert.equal((await handle(upload(big), mockStore())).status, 400);
  });

  test("a wrong teacher name cannot upload", async () => {
    const store = mockStore();
    const response = await handle(upload(pdfBytes(), { "x-teacher-name": "Someone" }), store);
    assert.equal(response.status, 403);
    assert.equal(store.set.mock.callCount(), 0);
  });

  test("an upload to an unknown course or CT 6 is refused", async () => {
    assert.equal((await handle(upload(pdfBytes(), { "x-course": "CSE%209999" }), mockStore())).status, 400);
    assert.equal((await handle(upload(pdfBytes(), { "x-ct": "6" }), mockStore())).status, 400);
  });

  test("a teacher can remove a PDF; a student cannot", async () => {
    const store = mockStore();
    await store.set("22/CSE 3201/CT5", pdfBytes(), {});
    const place = { series: "22", course: "CSE 3201", ct: 5 };
    assert.equal((await handle(post("delete", { login: STUDENT_22, ...place }), store)).status, 403);
    assert.equal(store.delete.mock.callCount(), 0);
    assert.equal((await handle(post("delete", { login: TEACHER, ...place }), store)).status, 200);
    assert.deepEqual(store.delete.mock.calls[0].arguments, ["22/CSE 3201/CT5"]);
  });
});
