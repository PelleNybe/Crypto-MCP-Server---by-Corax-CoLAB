import sys
from unittest.mock import MagicMock, patch


def test_screenshot_generation():
    mock_sync_playwright = MagicMock()
    mock_p = MagicMock()
    mock_browser = MagicMock()
    mock_page = MagicMock()

    mock_sync_playwright.return_value.__enter__.return_value = mock_p
    mock_p.chromium.launch.return_value = mock_browser
    mock_browser.new_page.return_value = mock_page

    mock_sync_api = MagicMock()
    mock_sync_api.sync_playwright = mock_sync_playwright
    mock_playwright = MagicMock()
    mock_playwright.sync_api = mock_sync_api

    with patch.dict(
        sys.modules,
        {
            "playwright": mock_playwright,
            "playwright.sync_api": mock_sync_api,
        },
    ):
        sys.modules.pop("screenshot", None)
        try:
            import screenshot  # noqa: F401
        finally:
            sys.modules.pop("screenshot", None)

    mock_p.chromium.launch.assert_called_once()
    mock_browser.new_page.assert_called_once()
    mock_page.goto.assert_called_once_with("http://localhost:5173")
    mock_page.screenshot.assert_called_once_with(path="screenshot.png")
    mock_browser.close.assert_called_once()
