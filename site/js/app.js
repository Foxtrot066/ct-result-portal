// Student: roll + registration number -> own series -> course -> view CT PDFs.
// Teacher: name + teacher ID -> any series -> course -> upload CT PDFs.
// Every request goes to the server (/api/...), which checks the login again,
// so the PDFs are shared by every computer. The login is kept only in memory:
// reloading or closing the page logs you out.
//
// Design patterns:
//   FACADE          (structural)  - Api hides fetch, headers, JSON and error handling behind
//                                   six simple methods (studentLogin, listCts, uploadPdf, ...).
//   FACTORY METHOD  (creational)  - CardFactory makes the right CT card for the logged-in role:
//                                   a view-only card for students, an upload card for teachers.
(function () {
  const $ = (selector) => document.querySelector(selector);
  let user = null;          // { role, label, series?, login }
  let objectUrl = null;     // URL of the PDF being shown

  // ---------- small helpers ----------
  function showMessage(box, text, type = "info") {
    box.textContent = text;
    box.className = `message message-${type}`;
    box.hidden = !text;
  }

  function option(value, label, disabled = false) {
    const node = document.createElement("option");
    node.value = value;
    node.textContent = label;
    node.disabled = disabled;
    return node;
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  // ---------- FACADE: the only place that talks to the server ----------
  // Every method throws an Error with a readable message when something goes wrong.
  const Api = {
    async send(action, body, headers = { "content-type": "application/json" }) {
      let response;
      try {
        response = await fetch(`${SERVER}/api/${action}`, { method: "POST", headers, body });
      } catch {
        throw new Error("The server could not be reached. Check your internet connection and try again.");
      }
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Something went wrong. Please try again.");
      }
      return response;
    },
    async post(action, data) {
      return Api.send(action, JSON.stringify(data));
    },
    async studentLogin(login) {
      return (await Api.post("student-login", login)).json();          // -> { series }
    },
    async teacherLogin(typed) {
      return (await Api.post("teacher-login", typed)).json();          // -> { name, id }
    },
    async listCts(login, series, course) {
      return (await (await Api.post("list", { login, series, course })).json()).cts;
    },
    async getPdf(login, series, course, ct) {
      return (await Api.post("pdf", { login, series, course, ct })).blob();
    },
    async uploadPdf(login, series, course, ct, file) {
      return Api.send("upload", file, {
        "content-type": "application/pdf",
        "x-teacher-name": encodeURIComponent(login.name),
        "x-teacher-id": login.id,
        "x-series": series,
        "x-course": encodeURIComponent(course),
        "x-ct": String(ct),
        "x-file-name": encodeURIComponent(file.name),
      });
    },
    async removePdf(login, series, course, ct) {
      return Api.post("delete", { login, series, course, ct });
    },
  };

  // Disables a button while the server works
  async function busy(button, work) {
    button.disabled = true;
    try {
      await work();
    } finally {
      button.disabled = false;
    }
  }

  // ---------- login ----------
  function showLogin(formId) {
    ["#role-view", "#student-login", "#teacher-login"].forEach((id) => { $(id).hidden = id !== formId; });
    showMessage($("#login-message"), "");
    const first = $(formId).querySelector("input");
    if (first) first.focus();
  }

  $("#choose-student").addEventListener("click", () => showLogin("#student-login"));
  $("#choose-teacher").addEventListener("click", () => showLogin("#teacher-login"));
  document.querySelectorAll(".back-button").forEach((b) => b.addEventListener("click", () => showLogin("#role-view")));


  $("#student-login").addEventListener("submit", (event) => {
    event.preventDefault();
    const login = { roll: $("#roll").value.trim(), reg: $("#reg").value.trim() };
    busy($("#student-login-btn"), async () => {
      try {
        const { series } = await Api.studentLogin(login);
        openPortal({ role: "student", label: `Roll ${login.roll}`, series, login });
      } catch (error) {
        showMessage($("#login-message"), error.message, "error");
      }
    });
  });

  $("#teacher-login").addEventListener("submit", (event) => {
    event.preventDefault();
    const typed = { name: $("#teacher-name").value, id: $("#teacher-id").value.trim() };
    busy($("#teacher-login-btn"), async () => {
      try {
        const teacher = await Api.teacherLogin(typed);
        openPortal({ role: "teacher", label: teacher.name, login: { name: teacher.name, id: String(teacher.id) } });
      } catch (error) {
        showMessage($("#login-message"), error.message, "error");
      }
    });
  });

  $("#logout-btn").addEventListener("click", () => {
    user = null;
    closeViewer();
    $("#portal-view").hidden = true;
    $("#auth-area").hidden = false;
    showLogin("#role-view");
  });

  // ---------- after login ----------
  function openPortal(who) {
    user = who;
    $("#student-login").reset();
    $("#teacher-login").reset();
    $("#user-label").textContent = user.label;
    $("#role-badge").textContent = user.role;
    $("#portal-lead").textContent = user.role === "student"
      ? "Choose your series and a course to see the CT result PDFs."
      : "Choose a series and a course, then upload the CT result PDF.";
    const seriesSelect = $("#series-select");
    seriesSelect.replaceChildren(option("", user.role === "student" ? "Choose your series" : "Choose a series"));
    Object.keys(SERIES).forEach((series) => {
      const locked = user.role === "student" && series !== user.series;
      seriesSelect.append(option(series, locked ? `${series} Series (not yours)` : `${series} Series`, locked));
    });
    loadCourses();
    $("#auth-area").hidden = true;
    $("#portal-view").hidden = false;
  }

  function loadCourses() {
    const seriesSelect = $("#series-select");
    const courseSelect = $("#course-select");
    showMessage($("#page-message"), "");
    if (user.role === "student" && seriesSelect.value && seriesSelect.value !== user.series) {
      seriesSelect.value = "";
      showMessage($("#page-message"), "You can only see the results of your own series.", "error");
    }
    const series = seriesSelect.value;
    courseSelect.replaceChildren(option("", series ? "Choose a course" : "Choose a series first"));
    if (series) SERIES[series].forEach((code) => courseSelect.append(option(code, code)));
    courseSelect.disabled = !series;
    loadCts();
  }

  async function loadCts() {
    const series = $("#series-select").value;
    const course = $("#course-select").value;
    const list = $("#ct-list");
    list.replaceChildren();
    closeViewer();
    $("#ct-hint").hidden = Boolean(course);
    if (!course) return;
    $("#ct-hint").hidden = false;
    $("#ct-hint").textContent = "Loading…";
    try {
      const cts = await Api.listCts(user.login, series, course);
      if ($("#course-select").value !== course || $("#series-select").value !== series) return;   // changed meanwhile
      list.replaceChildren(...cts.map((item) => CardFactory[user.role](series, course, item)));
      $("#ct-hint").hidden = true;
    } catch (error) {
      showMessage($("#page-message"), error.message, "error");
    } finally {
      $("#ct-hint").textContent = "Choose a series and a course first.";
    }
  }

  // Student: view only
  function studentCard(series, course, item) {
    if (!item.uploaded) {
      const card = element("div", "ct-card ct-pending");
      card.append(element("div", "ct-title", ctLabel(item.ct)), element("div", "ct-status", "Not uploaded yet"));
      return card;
    }
    const card = element("button", "ct-card ct-available");
    card.type = "button";
    card.dataset.ct = item.ct;
    card.append(element("div", "ct-title", ctLabel(item.ct)), element("div", "ct-status", "Result available"),
      element("div", "ct-note", `Uploaded ${new Date(item.uploadedAt).toLocaleDateString("en-GB")}`),
      element("span", "ct-action", "View result →"));
    card.addEventListener("click", () => busy(card, async () => {
      try {
        const file = await Api.getPdf(user.login, series, course, item.ct);
        openViewer(course, item.ct, file);
      } catch (error) {
        showMessage($("#page-message"), error.message, "error");
      }
    }));
    return card;
  }

  // Teacher: upload only
  function teacherCard(series, course, item) {
    const card = element("div", `ct-card ${item.uploaded ? "ct-available" : "ct-pending"}`);
    card.dataset.ct = item.ct;
    const note = item.uploaded
      ? `${item.fileName} · ${new Date(item.uploadedAt).toLocaleString("en-GB")} · ${item.teacherName}`
      : "Students will see “Not uploaded yet”.";
    const input = element("input", "file-input");
    input.type = "file";
    input.accept = "application/pdf,.pdf";
    input.id = `file-ct${item.ct}`;
    const button = element("button", "btn btn-primary", item.uploaded ? "Replace PDF" : "Upload PDF");
    button.type = "button";
    button.id = `upload-ct${item.ct}`;
    button.addEventListener("click", () => busy(button, async () => {
      const file = input.files[0];
      const message = $("#page-message");
      if (!file) return showMessage(message, "Choose a PDF file first.", "error");
      if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
        return showMessage(message, "Only PDF files can be uploaded.", "error");
      }
      if (file.size > MAX_PDF_MB * 1024 * 1024) return showMessage(message, `The PDF must be smaller than ${MAX_PDF_MB} MB.`, "error");
      try {
        showMessage(message, "Uploading…", "info");
        await Api.uploadPdf(user.login, series, course, item.ct, file);
        showMessage(message, `${ctLabel(item.ct)} result for ${course} (${series} Series) uploaded. Students can see it now.`, "success");
        loadCts();
      } catch (error) {
        showMessage(message, error.message, "error");
      }
    }));
    const buttons = element("div", "ct-buttons");
    buttons.append(button);
    if (item.uploaded) {
      const remove = element("button", "btn btn-danger", "Remove PDF");
      remove.type = "button";
      remove.id = `remove-ct${item.ct}`;
      remove.addEventListener("click", () => {
        if (!confirm(`Remove the ${ctLabel(item.ct)} result of ${course} (${series} Series)? Students will no longer see it.`)) return;
        busy(remove, async () => {
          try {
            await Api.removePdf(user.login, series, course, item.ct);
            showMessage($("#page-message"), `${ctLabel(item.ct)} result for ${course} removed.`, "info");
            loadCts();
          } catch (error) {
            showMessage($("#page-message"), error.message, "error");
          }
        });
      });
      buttons.append(remove);
    }
    card.append(element("div", "ct-title", ctLabel(item.ct)),
      element("div", "ct-status", item.uploaded ? "Uploaded" : "Not uploaded yet"),
      element("div", "ct-note", note), input, buttons);
    return card;
  }

  // ---------- FACTORY METHOD: the right card for each role ----------
  const CardFactory = { student: studentCard, teacher: teacherCard };

  // ---------- PDF viewer ----------
  function openViewer(course, ct, file) {
    closeViewer();
    objectUrl = URL.createObjectURL(new Blob([file], { type: "application/pdf" }));
    $("#viewer-title").textContent = `${course} · ${ctLabel(ct)}`;
    $("#pdf-frame").src = objectUrl;
    $("#newtab-link").href = objectUrl;
    $("#viewer").hidden = false;
    $("#viewer").scrollIntoView({ behavior: "smooth" });
  }

  function closeViewer() {
    $("#viewer").hidden = true;
    $("#pdf-frame").src = "about:blank";
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }

  $("#series-select").addEventListener("change", loadCourses);
  $("#course-select").addEventListener("change", loadCts);
  $("#close-viewer").addEventListener("click", closeViewer);
})();
