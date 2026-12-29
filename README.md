# Margin — PDF Research Workspace

A personal, browser-based PDF reader. PDFs are opened from the device; Google Drive is used to back up the original PDF and its annotations together.

## Features

- Open PDFs from the device.
- Render pages with PDF.js using page navigation, fit-to-width, and zoom controls.
- Select text to create highlights.
- Attach notes to selected passages and edit them from an inline popup.
- Save the original PDF and all annotations to Google Drive.
- Search annotations.
- Responsive layout for desktop and mobile browsers.

## Run locally

Requirements: Node.js 20 or newer and npm.

```bash
npm install
cp .env.example .env
npm run dev
```

You can open and annotate local PDFs without Google credentials. Changes remain in the current browser session until you choose **Save to Drive**.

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

7. Restart Vite. You can either select **Connect Drive** first or click **Save** after opening a PDF; the latter will start Google authorization when needed.

The application requests the `drive.file` scope. It does not request unrestricted access to the entire Drive. No Google API key or Picker API is required because PDFs are selected locally.

## Google Drive save layout

For a local file named `database-paper.pdf`, **Save to Drive** creates or reuses this folder:

```text
My Drive/
└── database-paper/
    ├── database-paper.pdf
    └── annotations.json
```

The PDF and its annotation JSON are uploaded together. Subsequent saves replace the existing files in that folder rather than creating another copy. PDF uploads use Drive's resumable upload protocol, which is more suitable for larger files and mobile connections.

When Drive is connected, opening a local PDF also checks the corresponding folder and restores its saved annotations.

The folder name is derived from the PDF filename without the `.pdf` extension. Files with identical names are treated as the same document in this initial implementation.

## Annotation data

The JSON file stores the PDF filename, file size, update timestamp, and annotations. Each annotation stores its type, selected text, page number, normalized page-relative rectangles, note text, and color. Coordinates are normalized rather than stored as screen pixels.

## Current limitations

- PDF is the only rendered format.
- The Drive access token is held in application memory; reconnect after a page reload.
- This is a single-writer MVP. Avoid saving the same PDF from multiple devices simultaneously; conflict detection and merging are not implemented.
- If the source PDF changes, existing highlight positions may need review.

## Build

```bash
npm run build
npm run preview
```
