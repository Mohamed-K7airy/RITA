import { useRef } from "react";
import { FileSpreadsheet, Loader2, Paperclip, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  mockAnalyzeSalesUpload,
  type UploadedFileMetadata,
} from "@/api/mocks/mockStreamAdapter";
import { Button } from "@/components/ui/button";

const ACCEPTED_EXTENSIONS = [".csv", ".xlsx", ".xls"];
const MAX_FILE_BYTES = 10 * 1024 * 1024;

interface FileUploadButtonProps {
  disabled?: boolean;
  onAddAttachment: (file: UploadedFileMetadata) => void;
  onUpdateAttachment: (id: string, patch: Partial<UploadedFileMetadata>) => void;
  onValidationError: (message: string) => void;
}

export function FileUploadButton({
  disabled = false,
  onAddAttachment,
  onUpdateAttachment,
  onValidationError,
}: FileUploadButtonProps) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const lower = file.name.toLowerCase();
    const isValidExt = ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
    if (!isValidExt) {
      onValidationError(t("chat.uploadInvalidType"));
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      onValidationError(t("chat.uploadTooLarge"));
      return;
    }

    const tempId = `tmp_${Date.now().toString(36)}`;
    onAddAttachment({
      id: tempId,
      name: file.name,
      sizeBytes: file.size,
      mimeType: file.type || "text/csv",
      status: "uploading",
    });

    try {
      const analyzed = await mockAnalyzeSalesUpload(file);
      onUpdateAttachment(tempId, { ...analyzed, id: tempId });
    } catch {
      onUpdateAttachment(tempId, { status: "error" });
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".csv,.xlsx,.xls"
        onChange={(e) => void handleFileChange(e)}
        className="hidden"
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        aria-label={t("chat.uploadLabel")}
        title={t("chat.uploadHint")}
        className="size-8 shrink-0 text-muted-foreground hover:text-foreground"
      >
        <Paperclip className="size-4" />
      </Button>
    </>
  );
}

interface AttachmentListProps {
  attachments: UploadedFileMetadata[];
  onRemove: (id: string) => void;
}

export function AttachmentList({ attachments, onRemove }: AttachmentListProps) {
  const { t, i18n } = useTranslation();
  const isArabic = i18n.language === "ar";
  if (attachments.length === 0) return null;

  return (
    <div className="mb-2 flex flex-wrap gap-1.5">
      {attachments.map((file) => (
        <div
          key={file.id}
          className="inline-flex items-center gap-1.5 rounded-lg border bg-secondary/70 px-2.5 py-1 text-xs text-foreground"
        >
          {file.status === "uploading" ? (
            <Loader2 className="size-3.5 animate-spin text-brand-blue" />
          ) : (
            <FileSpreadsheet className="size-3.5 text-emerald-600" />
          )}
          <span className="max-w-[140px] truncate font-medium">{file.name}</span>
          {file.status === "uploading" && (
            <span className="text-[11px] text-muted-foreground">
              {t("chat.uploading")}
            </span>
          )}
          {file.status === "analyzed" && file.summaryEn && (
            <span className="hidden text-[11px] text-emerald-700 sm:inline">
              · {isArabic ? file.summaryAr : file.summaryEn}
            </span>
          )}
          <button
            type="button"
            onClick={() => onRemove(file.id)}
            aria-label={t("app.close")}
            className="rounded p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <X className="size-3" />
          </button>
        </div>
      ))}
    </div>
  );
}
