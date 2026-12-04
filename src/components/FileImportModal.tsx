import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCode2,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import type { CsvAnalysis } from '../shared/types.ts';

interface FileImportModalProps {
  activeProjectId: string | 'all';
  defaultFolderId?: string | null;
  activeVaultId?: string;
  onImportComplete: (nodeId: string) => void;
  onClose: () => void;
}

const SAMPLE_CSV = `node_id;benchmark_name;node_count;latency_ms;passed;recorded_at
n1;FTS5 Prefix Lookup;10000;14.2;true;2026-09-09
n2;FTS5 Prefix Lookup;100000;31.8;true;2026-09-10
n3;3-Hop Graph Walk;10000;9.4;true;2026-09-11
n4;Malformed Telemetry Row;5000;oops_extra_col;true;2026-09-12;unexpected_7th_cell
n5;CSR Memory Index;100000;4.6;true;2026-09-14`;

const BINARY_EXTS = new Set(['pdf', 'xlsx', 'docx', 'pptx', 'epub']);

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read binary file.'));
    reader.readAsDataURL(file);
  });
}

export function FileImportModal({
  activeProjectId,
  defaultFolderId = null,
  activeVaultId = 'vault_local_primary',
  onImportComplete,
  onClose,
}: FileImportModalProps) {
  const [filename, setFilename] = useState('');
  const [mimeType, setMimeType] = useState('text/plain');
  const [content, setContent] = useState('');
  const [fileDataBase64, setFileDataBase64] = useState<string | null>(null);
  const [binaryByteLength, setBinaryByteLength] = useState<number>(0);
  const [csvAnalysis, setCsvAnalysis] = useState<CsvAnalysis | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const runPreviewIfCsv = async (name: string, text: string) => {
    if (name.toLowerCase().endsWith('.csv') || name.toLowerCase().endsWith('.tsv')) {
      const res = await fetch('/api/documents/csv-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: text }),
      });
      if (res.ok) {
        const data = await res.json();
        setCsvAnalysis(data.analysis);
      }
    } else {
      setCsvAnalysis(null);
    }
  };

  const handleFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    setFilename(file.name);
    setMimeType(
      file.type ||
        (ext === 'pdf'
          ? 'application/pdf'
          : ext === 'xlsx'
            ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            : 'text/plain'),
    );

    if (BINARY_EXTS.has(ext)) {
      const b64 = await readFileAsBase64(file);
      setFileDataBase64(b64);
      setBinaryByteLength(file.size);
      setContent('');
      setCsvAnalysis(null);
      setStatusMsg(
        `Loaded binary ${ext.toUpperCase()} (${file.size.toLocaleString()} bytes) ready for server extraction and preview.`,
      );
    } else {
      setFileDataBase64(null);
      setBinaryByteLength(0);
      const text = await file.text();
      setContent(text);
      setStatusMsg(null);
      await runPreviewIfCsv(file.name, text);
    }
  };

  const loadSampleCsv = async () => {
    setFileDataBase64(null);
    setBinaryByteLength(0);
    setStatusMsg(null);
    setFilename('benchmark_telemetry_sample.csv');
    setMimeType('text/csv');
    setContent(SAMPLE_CSV);
    await runPreviewIfCsv('benchmark_telemetry_sample.csv', SAMPLE_CSV);
  };

  const handleConvertAndDownloadXls = async () => {
    if (!content) return;
    const res = await fetch('/api/documents/csv-export-xlsx', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: filename || 'export.csv', content }),
    });
    if (!res.ok) return;
    const data = await res.json();
    const blob = new Blob([data.spreadsheetXml], { type: 'application/vnd.ms-excel' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = data.convertedFilename;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg(
      `Exported non-destructive workbook "${data.convertedFilename}" (original CSV preserved).`,
    );
  };

  const handleImportCommit = async () => {
    if (!filename.trim() || (!content.trim() && !fileDataBase64)) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/documents/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: filename.trim(),
          mimeType,
          content,
          fileDataBase64: fileDataBase64 ?? undefined,
          vaultId: activeVaultId,
          folderId: defaultFolderId,
          projectIds: activeProjectId !== 'all' ? [activeProjectId] : [],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Import failed');
      onImportComplete(data.node.id);
      onClose();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
      <div className="w-full max-w-3xl bg-[#151515] border border-[#2E2E2E] flex flex-col max-h-[88vh]">
        <div className="px-5 py-3.5 border-b border-[#262626] flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#F5F5F5]">
              Universal Document Processing Pipeline
            </h2>
            <p className="text-[11px] text-[#8A8A8A]">
              Import → Format Detection → Extraction → Validation → Preview → Non-Destructive
              Conversion → Node Creation
            </p>
          </div>
          <button onClick={onClose} className="p-1 text-[#8A8A8A] hover:text-[#F5F5F5]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* File Drop / Select */}
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 px-4 py-2 bg-[#F5F5F5] text-[#050505] text-xs font-semibold cursor-pointer hover:bg-[#E0E0E0]">
              <Upload className="w-3.5 h-3.5" />
              <span>Select File (.pdf, .xlsx, .csv, .md, .txt, .json, .xml, .html)</span>
              <input
                type="file"
                accept=".csv,.tsv,.md,.txt,.json,.xml,.html,.pdf,.docx,.xlsx,.pptx,.epub,.ts,.rs,.py"
                onChange={handleFileInput}
                className="hidden"
              />
            </label>
            <button
              type="button"
              onClick={loadSampleCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#333333] text-xs text-[#BDBDBD] hover:text-[#F5F5F5]"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#10B981]" />
              Load Semicolon CSV Sample (with Malformed Row)
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-[#8A8A8A] mb-1">Filename</label>
              <input
                value={filename}
                onChange={(e) => {
                  setFilename(e.target.value);
                  runPreviewIfCsv(e.target.value, content);
                }}
                placeholder="notes.md, report.pdf, workbook.xlsx, or dataset.csv"
                className="w-full bg-[#0A0A0A] border border-[#2F2F2F] px-3 py-1.5 text-xs font-mono text-[#F5F5F5]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#8A8A8A] mb-1">MIME / Format</label>
              <input
                value={mimeType}
                onChange={(e) => setMimeType(e.target.value)}
                className="w-full bg-[#0A0A0A] border border-[#2F2F2F] px-3 py-1.5 text-xs font-mono text-[#BDBDBD]"
              />
            </div>
          </div>

          {fileDataBase64 ? (
            <div className="border border-[#2E2E2E] bg-[#0D0D0D] p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-[#E5E5E5]">
                <FileCode2 className="w-4 h-4 text-[#A78BFA]" />
                <div>
                  <div className="font-mono font-medium">{filename}</div>
                  <div className="text-[11px] text-[#8A8A8A]">
                    Binary attachment buffered ({binaryByteLength.toLocaleString()} bytes) · PDF &
                    XLSX contents will be extracted and previewed automatically.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFileDataBase64(null);
                  setBinaryByteLength(0);
                  setStatusMsg(null);
                }}
                className="px-2.5 py-1 border border-[#333333] text-[11px] text-[#BDBDBD] hover:text-[#F5F5F5]"
              >
                Clear Binary
              </button>
            </div>
          ) : (
            <div>
              <label className="block text-[11px] text-[#8A8A8A] mb-1">
                Raw Source Content (Preserved Non-Destructively)
              </label>
              <textarea
                rows={5}
                value={content}
                onChange={(e) => {
                  setContent(e.target.value);
                  runPreviewIfCsv(filename, e.target.value);
                }}
                placeholder="Paste CSV, Markdown, JSON, XML, or plain text — or select a .pdf / .xlsx file above..."
                className="w-full bg-[#0A0A0A] border border-[#2F2F2F] px-3 py-2 text-xs font-mono text-[#E5E5E5]"
              />
            </div>
          )}

          {/* Real CSV Diagnostics */}
          {csvAnalysis && (
            <div className="border border-[#2E2E2E] bg-[#0D0D0D] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-[#F5F5F5] font-medium">
                  CSV Diagnostics · {csvAnalysis.delimiterLabel} · {csvAnalysis.encoding} ·{' '}
                  <span className="font-mono">{csvAnalysis.rowCount} rows</span>
                </div>
                <button
                  type="button"
                  onClick={handleConvertAndDownloadXls}
                  className="inline-flex items-center gap-1.5 px-3 py-1 border border-[#38BDF8]/50 text-[#38BDF8] text-[11px] hover:bg-[#38BDF8]/10"
                >
                  <Download className="w-3 h-3" /> Convert to Multi-Sheet Workbook (.xls)
                </button>
              </div>

              {csvAnalysis.malformedRows.length > 0 ? (
                <div className="border border-[#F59E0B]/40 bg-[#151515] p-2.5 text-xs text-[#F59E0B] space-y-1">
                  <div className="flex items-center gap-1.5 font-medium">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {csvAnalysis.malformedRows.length} Malformed Row(s) Detected
                  </div>
                  {csvAnalysis.malformedRows.map((m) => (
                    <div key={m.rowNumber} className="font-mono text-[11px] text-[#D4D4D4]">
                      Line {m.rowNumber}: expected {m.expectedCols} columns, found {m.actualCols}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-xs text-[#10B981]">
                  <CheckCircle2 className="w-3.5 h-3.5" /> All rows match header column schema.
                </div>
              )}

              {/* Column Type Inference */}
              <div className="overflow-x-auto border border-[#262626]">
                <table className="w-full text-left text-[11px] font-mono">
                  <thead className="bg-[#151515] text-[#BDBDBD] border-b border-[#262626]">
                    <tr>
                      {csvAnalysis.columns.map((col, idx) => (
                        <th key={idx} className="px-2.5 py-1.5">
                          <div>{col.name}</div>
                          <div className="text-[10px] text-[#38BDF8] font-normal">
                            {col.inferredType}
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#222222] text-[#D4D4D4]">
                    {csvAnalysis.previewRows.slice(0, 6).map((row, rIdx) => (
                      <tr key={rIdx}>
                        {csvAnalysis.headers.map((_, cIdx) => (
                          <td key={cIdx} className="px-2.5 py-1.5 truncate max-w-[140px]">
                            {row[cIdx] ?? ''}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {statusMsg && <p className="text-xs text-[#38BDF8]">{statusMsg}</p>}
        </div>

        <div className="px-5 py-3 border-t border-[#262626] flex items-center justify-end gap-3 bg-[#101010]">
          <button
            onClick={onClose}
            className="px-4 py-1.5 border border-[#333333] text-xs text-[#BDBDBD]"
          >
            Cancel
          </button>
          <button
            disabled={submitting || !filename.trim() || (!content.trim() && !fileDataBase64)}
            onClick={handleImportCommit}
            className="px-4 py-1.5 bg-[#F5F5F5] text-[#050505] text-xs font-semibold disabled:opacity-40"
          >
            {submitting ? 'Indexing to SQLite FTS5...' : 'Create Document Node'}
          </button>
        </div>
      </div>
    </div>
  );
}
