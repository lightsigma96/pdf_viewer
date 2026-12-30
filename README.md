# Margin — PDF Research Workspace

A personal, browser-based PDF reader. PDFs can be opened from the device or from the application's Google Drive library. Google Drive stores the PDF and its annotation JSON together.

## Features

- Open PDFs from the device.
- Load PDFs previously saved in the Google Drive library.
- Render pages with PDF.js using page navigation, fit-to-width, and zoom controls.
- Select text to create highlights.
- Attach notes to selected passages and edit them from an inline popup.
- Save the original PDF and all annotations to Google Drive.
- Search annotations.
- Switch between light and dark themes; the preference is remembered in the browser.
- Responsive layout for desktop and mobile browsers.

## Run locally

Requirements: Node.js 20 or newer and npm.

```bash
npm install
cp .env.example .env
npm run dev
```

You can open and annotate local PDFs without Google credentials. Changes remain in the current browser session until you choose **Save**.

## Google Cloud setup

1. Create or select a Google Cloud project.
2. Enable **Google Drive API**.
3. Configure the OAuth consent screen. For personal testing, an External app in Testing mode is sufficient; add your Google account as a test user.
4. Create an OAuth 2.0 Client ID with application type **Web application**. Add `http://localhost:5173` under Authorized JavaScript origins. Add `http://127.0.0.1:5173` if you use that address, and add your production HTTPS origin when deploying.
5. Add the scope `https://www.googleapis.com/auth/drive.file` to the OAuth consent configuration.
6. Copy the OAuth Client ID into `.env`:

```dotenv
VITE_GOOGLE_CLIENT_ID=...apps.googleusercontent.com
```

7. Restart Vite. Select **Connect Drive**, or click **Load from Drive** / **Save** to start Google authorization when needed.

The application requests the `drive.file` scope. Its Drive library only lists and loads PDFs saved by this application in its own library folder. It does not request unrestricted access to the entire Drive. No Google API key or Picker API is required.

## Google Drive library layout

The application uses this fixed parent folder in My Drive:

```text
My Drive/
└── research_papers_pdfs/
    ├── database-paper/
    │   ├── database-paper.pdf
    │   └── annotations.json
    └── postgres-internals/
        ├── postgres-internals.pdf
        └── annotations.json
```

- **Open PDF** selects a local file from the device.
- **Save** creates or updates the PDF folder, uploads/replaces the original PDF, and uploads/replaces `annotations.json`.
- **Load from Drive** lists PDFs saved in `research_papers_pdfs` and opens the selected PDF with its annotations.
- PDFs saved by the previous version directly under `My Drive/<pdf-name>/` are also discoverable. Their next save copies them into `research_papers_pdfs`; the old folder is left untouched.
- When Drive is connected, opening a local PDF checks the new library and then the previous folder layout for saved annotations.

The per-document folder name is derived from the PDF filename without the `.pdf` extension. Files with identical names are treated as the same document in this initial implementation.

## Annotation data

The JSON file stores the PDF filename, file size, update timestamp, and annotations. Each annotation stores its type, selected text, page number, normalized page-relative rectangles, note text, and color. Coordinates are normalized rather than stored as screen pixels.

## Current limitations

- PDF is the only rendered format.
- The Drive access token is held in application memory; reconnect after a page reload.
- The Drive library displays files saved by this application under `research_papers_pdfs`, not arbitrary PDFs elsewhere in My Drive.
- This is a single-writer MVP. Avoid saving the same PDF from multiple devices simultaneously; conflict detection and merging are not implemented.
- If the source PDF changes, existing highlight positions may need review.

## Build

```bash
npm run build
npm run preview
```
