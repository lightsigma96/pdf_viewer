export type AnchorRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type Annotation = {
  id: string;
  type: 'highlight' | 'note';
  pageNumber: number;
  selectedText: string;
  prefix: string;
  suffix: string;
  rects: AnchorRect[];
  note: string;
  color: 'yellow' | 'green' | 'blue' | 'pink';
  createdAt: string;
  updatedAt: string;
};

export type DriveDocument = {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  source: 'drive';
};

export type LocalDocument = {
  id: string;
  name: string;
  mimeType: string;
  source: 'local';
  file: File;
};

export type LibraryDocument = DriveDocument | LocalDocument;

export type LibraryManifest = {
  version: 1;
  documents: Array<Pick<DriveDocument, 'id' | 'name' | 'mimeType' | 'modifiedTime'>>;
};
