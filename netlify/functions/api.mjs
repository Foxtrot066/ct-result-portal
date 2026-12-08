// The only server code: checks logins and stores / serves the CT result PDFs.
// Runs as a Netlify Function; the PDFs are kept in Netlify Blobs (shared by every visitor).
//
//   POST /api/student-login   { roll, reg }                    -> { series }
//   POST /api/teacher-login   { name, id }                     -> { name, id }
//   POST /api/list            { login, series, course }        -> { cts: [...] }
//   POST /api/pdf             { login, series, course, ct }    -> the PDF file
//   POST /api/upload          PDF bytes + x-* headers (teacher) -> { ok }
//   POST /api/delete          { login, series, course, ct }    -> { ok }   (teacher)
// "login" is { roll, reg } for a student or { name, id } for a teacher; it is checked on every request.
//
// Design patterns:
//   PROXY   (structural)  - handle() stands in front of the file store and lets a request through
//                           only after the login and the series/role rules are checked.
//   COMMAND (behavioral)  - every action is its own handler object in ACTIONS; handle() just looks
//                           the action up and runs it, so a new action is one new entry.
import { getStore } from "@netlify/blobs";

const DEPT_CODE = "03";            // CSE
const STUDENTS_PER_SERIES = 180;
export const CT_NUMBERS = [1, 2, 3, 4, 5];   // CT 1-4 + one extra CT
const MAX_PDF_BYTES = 4 * 1024 * 1024;

// "32" -> CSE 3201, 3203, 3205, 3207, 3209
const courses = (level) => [1, 3, 5, 7, 9].map((n) => `CSE ${level}0${n}`);
export const SERIES = {
  "21": { firstReg: 343, courses: courses("42") },
  "22": { firstReg: 543, courses: courses("32") },
  "23": { firstReg: 743, courses: courses("31") },
  "24": { firstReg: 943, courses: courses("22") },
  "25": { firstReg: 1143, courses: courses("12") },
};

// Faculty of the Department of CSE, RUET, in the order of the official list
// (https://www.cse.ruet.ac.bd/teacher_list, 29 Nov 2026). IDs follow that seniority order from 10000.
const TEACHER_NAMES = [
  "Dr. Md. Shahid Uz Zaman", "Dr. Md. Nazrul Islam Mondal", "Dr. Md. Rabiul Islam", "Prof. Dr. Boshir Ahmed",
  "Prof. Dr. Md. Al Mamun", "A H M Sarowar Sattar", "Dr. Mir Md. Jahangir Kabir", "Dr. Md. Al Mehedi Hasan",
  "Professor Dr. Md. Ali Hossain", "Dr. Md. Arafat Hossain", "Shyla Afroge", "Rizoan Toufiq", "Dr. Julia Rahman",
  "Syed Tauhid Zuhori", "Firoz Mahmud", "Biprodip Pal", "Emrana Kabir Hashi", "Mumu Aktar", "Sadia Zaman Mishu",
  "Abu Sayeed", "Barshon Sen", "Mahit Kumar Paul", "Md. Asifur Rahman", "S. M. Mahedy Hasan", "Suhrid Shakhar Ghosh",
  "Bayezid Islam", "Nahin Ul Sadad", "Md. Zahirul Islam", "Md. Farukuzzaman Faruk", "Mohiuddin Ahmed",
  "Md. Azmain Yakin Srizon", "A. F. M. Minhazur Rahman", "Farjana Parvin", "Utsha Das", "Md. Nasif Osman Khansur",
  "Md. Farhan Shakib", "Md. Sozib Hossain", "S.M. Shovan", "Md Rakibul Haque", "Tasmia Jannat", "Md. Mazharul Islam",
  "Khaled Zinnurine", "Saniul Islam Anik", "Mohammad Sakif Alam", "Md. Touhidul Islam", "Md. Fahim Faisal",
  "Md. Hedayetul Islam Sovon",
];
export const TEACHERS = TEACHER_NAMES.map((name, index) => ({ id: 10000 + index, name }));

// ---------- login rules ----------
// The series of a valid student login, or null
export function studentSeries(roll, reg) {
  const match = /^(\d{2})(\d{2})(\d{3})$/.exec(String(roll ?? "").trim());
  if (!match || match[2] !== DEPT_CODE || !SERIES[match[1]]) return null;
  const serial = Number(match[3]);
  if (serial < 1 || serial > STUDENTS_PER_SERIES) return null;
  const expected = SERIES[match[1]].firstReg + serial - 1;
  const given = String(reg ?? "").trim();
  return /^\d+$/.test(given) && Number(given) === expected ? match[1] : null;
}

// "Prof. Dr. Md. Al Mamun" and "md al mamun" count as the same name
export const simplifyName = (text) =>
  String(text ?? "").toLowerCase().replace(/\b(professor|prof|dr)\b\.?/g, " ").replace(/[^a-z0-9]/g, "");

export function findTeacher(name, id) {
  const simple = simplifyName(name);
  return simple ? TEACHERS.find((t) => String(t.id) === String(id ?? "").trim() && simplifyName(t.name) === simple) : null;
}

// Who is asking: { role: "student", series } | { role: "teacher", teacher } | null
export function whoIs(login = {}) {
  if (login.roll !== undefined) {
    const series = studentSeries(login.roll, login.reg);
    return series ? { role: "student", series } : null;
  }
  const teacher = findTeacher(login.name, login.id);
  return teacher ? { role: "teacher", teacher } : null;
}

const validPlace = (series, course, ct) =>
  Boolean(SERIES[series] && SERIES[series].courses.includes(course) && (ct === undefined || CT_NUMBERS.includes(Number(ct))));

// ---------- responses ----------
// Lets the page also work when index.html is opened straight from the folder (or another address)
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type, x-teacher-name, x-teacher-id, x-series, x-course, x-ct, x-file-name",
};
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json", "cache-control": "no-store" } });
const fail = (error, status = 400) => json({ error }, status);
const blobKey = (series, course, ct) => `${series}/${course}/CT${ct}`;

// ---------- COMMAND: one handler per action ----------
// Actions that need a logged-in user get ctx = { store, body, who }.
const ACTIONS = {
  "student-login": {
    needsLogin: false,
    run: ({ body }) => {
      const series = studentSeries(body.roll, body.reg);
      return series ? json({ series }) : fail("Roll and registration number do not match.", 401);
    },
  },

  "teacher-login": {
    needsLogin: false,
    run: ({ body }) => {
      const teacher = findTeacher(body.name, body.id);
      return teacher ? json({ name: teacher.name, id: teacher.id }) : fail("Name and teacher ID do not match.", 401);
    },
  },

  list: {
    needsLogin: true,
    run: async ({ store, body }) => {
      const cts = [];
      for (const number of CT_NUMBERS) {
        const found = await store.getMetadata(blobKey(body.series, body.course, number));
        cts.push(found ? { ct: number, uploaded: true, ...found.metadata } : { ct: number, uploaded: false });
      }
      return json({ cts });
    },
  },

  pdf: {
    needsLogin: true,
    run: async ({ store, body }) => {
      const file = await store.get(blobKey(body.series, body.course, body.ct), { type: "arrayBuffer" });
      if (!file) return fail("This CT result has not been uploaded yet.", 404);
      return new Response(file, { headers: { ...CORS, "content-type": "application/pdf", "cache-control": "no-store" } });
    },
  },

  delete: {
    needsLogin: true,
    teacherOnly: "Only teachers can remove PDFs.",
    run: async ({ store, body }) => {
      if (!CT_NUMBERS.includes(Number(body.ct))) return fail("Unknown CT.");
      await store.delete(blobKey(body.series, body.course, body.ct));
      return json({ ok: true });
    },
  },
};

// Upload sends the PDF bytes as the body, so its details come in x-* headers
async function runUpload(request, store) {
  const header = (name) => decodeURIComponent(request.headers.get(name) || "");
  const who = whoIs({ name: header("x-teacher-name"), id: header("x-teacher-id") });
  if (!who || who.role !== "teacher") return fail("Only teachers can upload.", 403);
  const series = header("x-series");
  const course = header("x-course");
  const ct = Number(header("x-ct"));
  if (!validPlace(series, course, ct)) return fail("Unknown series, course or CT.");
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength === 0) return fail("The file is empty.");
  if (bytes.byteLength > MAX_PDF_BYTES) return fail("The PDF must be smaller than 4 MB.");
  if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") return fail("Only PDF files can be uploaded.");
  await store.set(blobKey(series, course, ct), bytes, {
    metadata: {
      fileName: header("x-file-name").slice(0, 200) || `CT${ct}.pdf`,
      teacherId: who.teacher.id,
      teacherName: who.teacher.name,
      uploadedAt: new Date().toISOString(),
    },
  });
  return json({ ok: true });
}

// ---------- PROXY: every request is checked here before the store is used ----------
export async function handle(request, store) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "POST") return fail("Not found.", 404);
  const name = new URL(request.url).pathname.split("/").pop();
  if (name === "upload") return runUpload(request, store);

  const action = ACTIONS[name];
  if (!action) return fail("Not found.", 404);
  let body;
  try {
    body = await request.json();
  } catch {
    return fail("Bad request.");
  }
  if (!action.needsLogin) return action.run({ body });

  const who = whoIs(body.login);
  if (!who) return fail("Please log in again.", 401);
  if (!validPlace(body.series, body.course, body.ct)) return fail("Unknown series, course or CT.");
  if (who.role === "student" && body.series !== who.series) return fail("You can only see the results of your own series.", 403);
  if (action.teacherOnly && who.role !== "teacher") return fail(action.teacherOnly, 403);
  return action.run({ store, body, who });
}

// Netlify calls this for every request to /api/*; the real store is Netlify Blobs
export default (request) => handle(request, getStore({ name: "ct-results", consistency: "strong" }));

export const config = { path: "/api/*" };
