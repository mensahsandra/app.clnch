import { useState, useRef } from 'react';
import {
  UploadCloud,
  FileText,
  FileCheck,
  CheckCircle2,
  Trash2,
  Brain,
  Search,
  Eye,
  ShieldCheck,
  AlertCircle,
  FileCode,
  Image,
  ArrowRight,
} from 'lucide-react';
import { useMemory } from '../context/MemoryContext';
import posthog, { isPostHogConfigured } from '../posthog';

export default function ImportsPage() {
  const { imports, addImport, commitImportToMemory, deleteImport } = useMemory();

  const [selectedImportId, setSelectedImportId] = useState<string | null>(
    () => imports[0]?.id ?? null
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    setIsUploading(true);

    // Simulate reliable local parsing based on file type
    setTimeout(() => {
      let simulatedText = '';
      const nameLower = file.name.toLowerCase();

      if (nameLower.includes('scholarship') || nameLower.includes('fellowship') || nameLower.includes('poster')) {
        simulatedText = `Mastercard Foundation Scholars Program (2026/2027 Cycle)\nStatus: Pending Official Opening (Target: November 2026)\nEligibility: Sub-Saharan African citizenship, academic excellence, leadership potential.\nBenefits: Full tuition coverage, living allowance, mentorship, and career readiness training.\nOfficial Link: https://mastercardfdn.org/all/scholars/`;
      } else if (nameLower.endsWith('.pdf')) {
        simulatedText = `Document: ${file.name}\nExtracted Content:\nExecutive summary of applicant experience and technical deliverables. Includes 3 peer-reviewed conference publications, 2 collaborative open-source repos, and a verified record of community technology workshops.`;
      } else {
        simulatedText = `File: ${file.name}\nImported text facts for CLNCH context analysis.\nContains notes on research timeline, institutional requirements, and mentor correspondence.`;
      }

      addImport({
        fileName: file.name,
        fileType: file.type || file.name.split('.').pop()?.toUpperCase() || 'DOCUMENT',
        fileSize: `${Math.round(file.size / 1024)} KB`,
        status: 'ready',
        extractedText: simulatedText,
      });
      if (isPostHogConfigured) {
        posthog.capture('document_imported');
      }

      setIsUploading(false);
    }, 800);
  };

  const filteredImports = imports.filter((i) =>
    searchQuery.trim() === '' || i.fileName.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const selectedRecord =
    imports.find((i) => i.id === selectedImportId) || filteredImports[0] || null;

  return (
    <div className="flex h-full bg-cream overflow-hidden">
      {/* ── PANEL 2: Middle Section (Upload History & Search) ── */}
      <div className="w-[340px] flex-shrink-0 bg-card-white border-r border-card-border flex flex-col h-full overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-card-border flex-shrink-0">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <UploadCloud className="w-5 h-5 text-burnt-orange" />
              <h1 className="text-base font-bold text-charcoal">Import & Uploads</h1>
            </div>
            <button
              onClick={() => fileInputRef.current?.click()}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-burnt-orange text-white hover:bg-burnt-orange/90 transition-all shadow-xs"
            >
              Upload
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate/50 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search uploaded files..."
              className="w-full bg-cream border border-card-border rounded-xl pl-8 pr-3 py-1.5 text-xs text-charcoal placeholder:text-slate/50 focus:outline-none focus:ring-1 focus:ring-burnt-orange"
            />
          </div>
        </div>

        {/* Upload history list */}
        <div className="flex-1 overflow-y-auto divide-y divide-card-border/60">
          {filteredImports.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate">
              No files imported yet. Drag and drop a document or screenshot to start.
            </div>
          ) : (
            filteredImports.map((rec) => {
              const isSelected = selectedRecord?.id === rec.id;
              const isCommitted = rec.status === 'committed';
              return (
                <div
                  key={rec.id}
                  onClick={() => setSelectedImportId(rec.id)}
                  className={`p-3.5 cursor-pointer text-left transition-colors flex flex-col gap-1 ${
                    isSelected
                      ? 'bg-burnt-orange/8 border-l-2 border-burnt-orange'
                      : 'hover:bg-cream-fill'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-charcoal truncate">
                      {rec.fileName}
                    </span>
                    <span className="text-[10px] text-slate/60 flex-shrink-0">{rec.fileSize}</span>
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-slate/70">
                    <span>{new Date(rec.uploadedAt).toLocaleDateString()}</span>
                    <span
                      className={`font-semibold ${
                        isCommitted ? 'text-green-600' : 'text-burnt-orange'
                      }`}
                    >
                      {isCommitted ? 'Committed to Memory' : 'Ready for Review'}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* ── PANEL 3: Main Workspace (Dropzone & Extraction Review) ── */}
      <div className="flex-1 flex flex-col h-full bg-cream overflow-hidden">
        <div className="flex-1 overflow-y-auto p-10 max-w-3xl mx-auto w-full space-y-6">
          {/* Hidden File Input */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.md,.txt,.json,.png,.jpg,.jpeg"
            onChange={(e) => handleFiles(e.target.files)}
            className="hidden"
          />

          {/* Drag & Drop Area */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              handleFiles(e.dataTransfer.files);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all ${
              dragActive
                ? 'border-burnt-orange bg-burnt-orange/10'
                : 'border-card-border bg-card-white hover:border-burnt-orange/60'
            }`}
          >
            <div className="w-12 h-12 bg-burnt-orange/10 rounded-2xl flex items-center justify-center mx-auto mb-3 text-burnt-orange">
              <UploadCloud className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-charcoal mb-1">
              {isUploading ? 'Extracting text and context...' : 'Upload documents, flyers, or screenshots'}
            </h3>
            <p className="text-xs text-slate max-w-sm mx-auto mb-4 leading-relaxed">
              Drag & drop files here, or click to browse. Supported formats: PDF, Markdown, TXT, JSON, and PNG/JPG images.
            </p>
            <div className="flex items-center justify-center gap-2 text-[11px] text-slate/70">
              <span className="px-2 py-0.5 bg-cream rounded">PDF (up to 20MB)</span>
              <span className="px-2 py-0.5 bg-cream rounded">Screenshots / Posters</span>
              <span className="px-2 py-0.5 bg-cream rounded">Markdown</span>
            </div>
          </div>

          {/* Selected Import Inspection Card */}
          {selectedRecord ? (
            <div className="bg-card-white rounded-2xl border border-card-border p-6 shadow-xs space-y-4">
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <FileCheck className="w-4 h-4 text-green-600" />
                    <span className="text-xs font-bold text-slate uppercase tracking-wider">
                      Extracted Text Preview
                    </span>
                  </div>
                  <h4 className="text-base font-bold text-charcoal">{selectedRecord.fileName}</h4>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => deleteImport(selectedRecord.id)}
                    className="p-2 rounded-lg text-red-500 hover:bg-red-50 transition-colors"
                    title="Delete record"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Text viewer */}
              <div className="bg-cream rounded-xl p-4 font-mono text-xs text-charcoal leading-relaxed whitespace-pre-wrap max-h-64 overflow-y-auto">
                {selectedRecord.extractedText}
              </div>

              {/* Commit button */}
              <div className="pt-2 flex items-center justify-between">
                <span className="text-xs text-slate">
                  {selectedRecord.memoryCreated
                    ? 'Saved in Memory as a verified source.'
                    : 'Review text before adding it to your personal memory.'}
                </span>

                {!selectedRecord.memoryCreated ? (
                  <button
                    onClick={() => {
                      commitImportToMemory(selectedRecord.id);
                      if (isPostHogConfigured) {
                        posthog.capture('import_committed_to_memory');
                      }
                    }}
                    className="px-4 py-2 bg-burnt-orange text-white rounded-xl text-xs font-semibold hover:bg-burnt-orange/90 transition-colors shadow-xs flex items-center gap-1.5"
                  >
                    <Brain className="w-3.5 h-3.5" />
                    <span>Commit to Memory</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5 text-xs text-green-600 font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Saved in Memory</span>
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
