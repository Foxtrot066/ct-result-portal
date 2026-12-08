"""End-to-end tests: a real Chrome browser uses the portal like a student and a teacher.

Run:  python -m pytest tests/e2e -v
The upload test uses 25 Series, CSE 1209, Extra CT and removes its file again at the end.
"""
import pytest
from selenium.webdriver.common.by import By
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.support.ui import Select, WebDriverWait

WAIT = 20   # seconds; the live server can take a moment on the first request


def wait(driver):
    return WebDriverWait(driver, WAIT)


def message(driver, css):
    box = wait(driver).until(EC.visibility_of_element_located((By.CSS_SELECTOR, css)))
    wait(driver).until(lambda d: box.text.strip() != "")
    return box.text


def student_login(driver, roll, reg):
    driver.find_element(By.ID, "choose-student").click()
    driver.find_element(By.ID, "roll").send_keys(roll)
    driver.find_element(By.ID, "reg").send_keys(reg)
    driver.find_element(By.ID, "student-login-btn").click()


def teacher_login(driver, name, teacher_id):
    driver.find_element(By.ID, "choose-teacher").click()
    driver.find_element(By.ID, "teacher-name").send_keys(name)
    driver.find_element(By.ID, "teacher-id").send_keys(teacher_id)
    driver.find_element(By.ID, "teacher-login-btn").click()


def logged_in(driver):
    wait(driver).until(EC.visibility_of_element_located((By.ID, "portal-view")))


def choose(driver, select_id, value):
    wait(driver).until(lambda d: any(o.get_attribute("value") == value
                                     for o in Select(d.find_element(By.ID, select_id)).options))
    Select(driver.find_element(By.ID, select_id)).select_by_value(value)


def cards(driver, count=5):
    def ready(d):
        found = d.find_elements(By.CSS_SELECTOR, "#ct-list .ct-card")
        return found if len(found) == count else False
    return wait(driver).until(ready)


def log_out(driver):
    driver.find_element(By.ID, "logout-btn").click()
    wait(driver).until(EC.visibility_of_element_located((By.ID, "role-view")))


# ---------- first screen and logins ----------

def test_first_screen_asks_student_or_teacher(app):
    assert app.find_element(By.ID, "choose-student").is_displayed()
    assert app.find_element(By.ID, "choose-teacher").is_displayed()


def test_wrong_registration_number_is_refused(app):
    student_login(app, "2203001", "544")
    assert "do not match" in message(app, "#login-message")
    assert not app.find_element(By.ID, "portal-view").is_displayed()


def test_roll_of_another_department_is_refused(app):
    student_login(app, "2202001", "543")
    assert "do not match" in message(app, "#login-message")


def test_wrong_teacher_id_is_refused(app):
    teacher_login(app, "Farjana Parvin", "10031")
    assert "do not match" in message(app, "#login-message")


# ---------- student ----------

def test_student_can_only_open_their_own_series(app):
    student_login(app, "2203001", "543")
    logged_in(app)
    options = {o.get_attribute("value"): o.get_attribute("disabled") is not None
               for o in Select(app.find_element(By.ID, "series-select")).options if o.get_attribute("value")}
    assert options == {"21": True, "22": False, "23": True, "24": True, "25": True}


def test_student_sees_five_courses_and_five_ct_slots_without_upload_buttons(app):
    student_login(app, "2203001", "543")
    logged_in(app)
    choose(app, "series-select", "22")
    courses = [o.get_attribute("value") for o in Select(app.find_element(By.ID, "course-select")).options][1:]
    assert courses == ["CSE 3201", "CSE 3203", "CSE 3205", "CSE 3207", "CSE 3209"]
    choose(app, "course-select", "CSE 3201")
    titles = [c.find_element(By.CSS_SELECTOR, ".ct-title").text for c in cards(app)]
    assert titles == ["CT 1", "CT 2", "CT 3", "CT 4", "Extra CT"]
    assert app.find_elements(By.CSS_SELECTOR, "#ct-list input[type=file]") == []


# ---------- teacher ----------

def test_teacher_can_open_every_series(app):
    teacher_login(app, "farjana parvin", "10032")
    logged_in(app)
    assert "Farjana Parvin" in app.find_element(By.ID, "user-label").text
    disabled = [o for o in Select(app.find_element(By.ID, "series-select")).options if o.get_attribute("disabled")]
    assert disabled == []


def test_teacher_cannot_upload_a_file_that_is_not_a_pdf(app, tmp_path):
    notes = tmp_path / "notes.txt"
    notes.write_text("not a pdf")
    teacher_login(app, "Farjana Parvin", "10032")
    logged_in(app)
    choose(app, "series-select", "25")
    choose(app, "course-select", "CSE 1209")
    cards(app)
    app.find_element(By.ID, "file-ct4").send_keys(str(notes))
    app.find_element(By.ID, "upload-ct4").click()
    assert "Only PDF" in message(app, "#page-message")


def test_upload_view_and_remove_round_trip(app, sample_pdf):
    # 1. Teacher uploads to 25 Series, CSE 1209, Extra CT
    teacher_login(app, "Farjana Parvin", "10032")
    logged_in(app)
    choose(app, "series-select", "25")
    choose(app, "course-select", "CSE 1209")
    extra = cards(app)[4]
    if "Not uploaded yet" not in extra.text:
        pytest.skip("Someone already uploaded a real PDF to this slot; not touching it.")
    app.find_element(By.ID, "file-ct5").send_keys(str(sample_pdf))
    app.find_element(By.ID, "upload-ct5").click()
    wait(app).until(lambda d: "uploaded" in d.find_element(By.ID, "page-message").text)
    log_out(app)

    # 2. A 25-series student sees it and opens it
    student_login(app, "2503001", "1143")
    logged_in(app)
    choose(app, "series-select", "25")
    choose(app, "course-select", "CSE 1209")
    wait(app).until(lambda d: "Result available" in cards(d)[4].text)
    cards(app)[4].click()
    frame = wait(app).until(EC.visibility_of_element_located((By.ID, "pdf-frame")))
    wait(app).until(lambda d: frame.get_attribute("src").startswith("blob:"))
    log_out(app)

    # 3. The teacher removes it; the slot is empty again
    teacher_login(app, "Farjana Parvin", "10032")
    logged_in(app)
    choose(app, "series-select", "25")
    choose(app, "course-select", "CSE 1209")
    wait(app).until(EC.element_to_be_clickable((By.ID, "remove-ct5"))).click()
    wait(app).until(EC.alert_is_present()).accept()
    wait(app).until(lambda d: "removed" in d.find_element(By.ID, "page-message").text)
    wait(app).until(lambda d: "Not uploaded yet" in cards(d)[4].text)
