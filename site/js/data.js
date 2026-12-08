// Series and courses shown in the dropdowns.
// Logins, teacher IDs and the PDFs are checked on the server (netlify/functions/api.mjs):
// keep the course lists in both files the same.
// The online server. Used both on the website and when index.html is opened from the folder.
const SERVER = "https://cse-ct-result-portal.netlify.app";

const CT_NUMBERS = [1, 2, 3, 4, 5];   // CT 1-4 + one extra CT
const MAX_PDF_MB = 4;

// "32" -> CSE 3201, 3203, 3205, 3207, 3209
const courses = (level) => [1, 3, 5, 7, 9].map((n) => `CSE ${level}0${n}`);
const SERIES = {
  "21": courses("42"),
  "22": courses("32"),
  "23": courses("31"),
  "24": courses("22"),
  "25": courses("12"),
};

const ctLabel = (ct) => (Number(ct) === 5 ? "Extra CT" : `CT ${ct}`);


// check teachers in the browser (no server call needed)
const TEACHERS = [
  { id: 99001, name: "Example Teacher One" },
  { id: 99002, name: "Example Teacher Two" },
];