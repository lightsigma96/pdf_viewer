# Margin — PDF Research Workspace

A personal, browser-based PDF reader with Google Drive storage, text highlighting, inline notes, and JSON annotation files.

## Features

- Open a PDF from your device or choose one from Google Drive.
- Render pages with PDF.js using page navigation and zoom controls.
- Select text to create persistent highlights.
- Attach notes to selected passages and edit them from an inline popup.
- Save one JSON annotation file per Drive PDF in a `PDF Reader Data` folder.
- Search annotations and export annotation JSON.
- Responsive layout intended for desktop and mobile browsers.

## Run locally

Requirements: Node.js 20 or newer and npm.

```bash
npm install
cp .env.example .env
npm run dev
```

Local PDF viewing and annotation work without Google credentials for the current browser session. Local annotations can be exported as JSON but are not automatically persisted after the page is closed.

## Google Cloud setup

1. Create or select a Google Cloud project.
2. Enable **Google Drive API** and **Google Picker API**.
3. Configure the OAuth consent screen. For personal testing, an External app in Testing mode is sufficient; add your Google account as a test user.
4. Create an OAuth 2.0 Client ID with application type **Web application**. Add `http://localhost:5173` under Authorized JavaScript origins. Add your production HTTPS origin when deploying.
5. Create a browser API key. Restrict it to the Google Picker API where possible, and add HTTP referrer restrictions for your development and production origins.
6. Copy the OAuth client ID, API key, and numeric Google Cloud project number into `.env`:

```dotenv
VITE_GOOGLE_CLIENT_ID=...apps.googleusercontent.com
VITE_GOOGLE_API_KEY=...
VITE_GOOGLE_APP_ID=123456789012
```

7. Restart the Vite server and select **Connect Drive**, then **Add from Drive**.

The application requests the `drive.file` OAuth scope. It is designed around files explicitly selected using Google Picker; it does not request unrestricted access to the whole Drive. The app creates a visible `PDF Reader Data` folder and stores files named `annotations-<drive-file-id>.json` there.

## Annotation data

Each JSON file contains the document ID, update timestamp, and annotations. An annotation stores its selected text, page number, normalized page-relative rectangles, note text, and color. Coordinates are normalized rather than stored as screen pixels.

## Current limitations

- PDF is the only rendered format in this version.
- Drive PDFs and their annotations persist in Google Drive. Local PDF annotations require manual JSON export.
- The Drive token is held in application memory; reconnect after a page reload.
- This is a single-writer MVP. Avoid editing the same annotation file simultaneously on multiple devices; conflict detection/merging is not implemented.
- If the source PDF is replaced with a materially different revision, highlight positions may need correction.

## Build

```bash
npm run build
npm run preview
```
