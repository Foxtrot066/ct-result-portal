"""Shared set-up for the Selenium end-to-end tests.

The tests open the real website in Chrome (headless unless HEADLESS=0) and click through it
like a student and a teacher would. SITE_URL chooses which copy is tested (default: the live site).
"""
import os

import pytest
from selenium import webdriver

SITE_URL = os.environ.get("SITE_URL", "https://cse-ct-result-portal.netlify.app")


@pytest.fixture(scope="session")
def browser():
    options = webdriver.ChromeOptions()
    if os.environ.get("HEADLESS", "1") != "0":
        options.add_argument("--headless=new")
    options.add_argument("--window-size=1280,900")
    options.add_argument("--no-sandbox")            # needed on the GitHub Actions Linux runner
    options.add_argument("--disable-dev-shm-usage")
    driver = webdriver.Chrome(options=options)
    yield driver
    driver.quit()


@pytest.fixture
def app(browser):
    """A fresh copy of the portal (reloading logs out, so every test starts at the first screen)."""
    browser.get(SITE_URL)
    return browser


@pytest.fixture
def sample_pdf(tmp_path):
    path = tmp_path / "selenium-test.pdf"
    path.write_bytes(
        b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n"
        b"2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n"
        b"3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\n"
        b"trailer<</Root 1 0 R>>\n%%EOF\n"
    )
    return path
