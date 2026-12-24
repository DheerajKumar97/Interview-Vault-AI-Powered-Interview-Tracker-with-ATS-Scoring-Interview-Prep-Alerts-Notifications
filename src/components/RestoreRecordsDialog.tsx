import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, RotateCcw, Database } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { API_BASE_URL } from "@/config/api";
import { useLanguage } from "@/contexts/LanguageContext";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export interface TimeTravelRecord {
  id: string;
  original_application_id: string;
  name: string | null;
  job_title: string;
  current_status: string;
  applied_date: string | null;
  deleted_by_source: "ui" | "crud_agent";
  deleted_at: string;
  expires_at: string;
  days_remaining: number;
}

export interface RestoredRecordSummary {
  id: string;
  time_travel_id: string;
  company_name: string;
  job_title: string;
  current_status: string;
}

interface RestoreRecordsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRestored: (restoredCount: number, restoredRecords: RestoredRecordSummary[]) => void;
}

export function RestoreRecordsDialog({
  open,
  onOpenChange,
  onRestored,
}: RestoreRecordsDialogProps) {
  const { t } = useLanguage();
  const [records, setRecords] = useState<TimeTravelRecord[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [tableReady, setTableReady] = useState(true);

  const fetchDeletedRecords = useCallback(async () => {
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) {
        setRecords([]);
        toast.error(t("Please sign in to view deleted records"));
        return;
      }

      const response = await fetch(`${API_BASE_URL}/time-travel/records`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload?.detail || payload?.message || "Failed to fetch deleted records");
      }

      setTableReady(payload.tableReady !== false);
      setRecords(Array.isArray(payload.records) ? payload.records : []);
      setSelectedIds([]);
    } catch (error: any) {
      console.error("Failed to fetch Time Travel records:", error);
      toast.error(error?.message || t("Failed to load deleted records"));
      setRecords([]);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (open) {
      fetchDeletedRecords();
    } else {
      setSelectedIds([]);
    }
  }, [open, fetchDeletedRecords]);

  const allSelected = useMemo(
    () => records.length > 0 && selectedIds.length === records.length,
    [records.length, selectedIds.length]
  );

  const toggleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedIds(records.map((r) => r.id));
    } else {
      setSelectedIds([]);
    }
  };

  const toggleRow = (id: string, checked: boolean) => {
    setSelectedIds((prev) =>
      checked ? (prev.includes(id) ? prev : [...prev, id]) : prev.filter((item) => item !== id)
    );
  };

  const handleRestoreSelected = async () => {
    if (selectedIds.length === 0 || restoring) return;

    setRestoring(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) {
        toast.error(t("Please sign in to restore records"));
        return;
      }

      const response = await fetch(`${API_BASE_URL}/time-travel/restore`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ timeTravelIds: selectedIds }),
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload?.detail || payload?.message || "Failed to restore selected records");
      }

      const restoredIds: string[] = Array.isArray(payload.restoredTimeTravelIds)
        ? payload.restoredTimeTravelIds
        : selectedIds;
      const restoredCount: number = Number(payload.restoredCount ?? restoredIds.length);
      const restoredRecords: RestoredRecordSummary[] = Array.isArray(payload.restoredRecords)
        ? payload.restoredRecords
        : [];

      const remaining = records.filter((r) => !restoredIds.includes(r.id));
      setRecords(remaining);
      setSelectedIds([]);
      onRestored(restoredCount, restoredRecords);

      if (remaining.length === 0) {
        onOpenChange(false);
      }
    } catch (error: any) {
      console.error("Failed to restore records:", error);
      toast.error(error?.message || t("Failed to restore selected records"));
    } finally {
      setRestoring(false);
    }
  };

  const formatDate = (raw: string | null | undefined) => {
    if (!raw) return "-";
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? "-" : parsed.toLocaleDateString();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <RotateCcw className="h-5 w-5 text-purple-600" />
            {t("Restore Deleted Records")}
          </DialogTitle>
          <DialogDescription>
            {t(
              "Select deleted applications to restore back to your main tracker. Records are preserved in Time Travel for 90 days before automatic truncation."
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto border rounded-lg min-h-[200px]">
          {loading ? (
            <div className="flex items-center justify-center py-14 text-sm text-muted-foreground gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-purple-600" />
              {t("Loading deleted records...")}
            </div>
          ) : !tableReady ? (
            <div className="flex flex-col items-center justify-center py-12 px-6 text-center gap-2">
              <Database className="h-8 w-8 text-amber-500" />
              <p className="font-semibold text-sm">
                {t("Time Travel table is not initialized in Supabase yet")}
              </p>
              <p className="text-xs text-muted-foreground max-w-md">
                {t(
                  "Run supabase/migrations/20261224_create_applications_time_travel.sql in the Supabase SQL Editor to enable 90-day Time Travel recovery."
                )}
              </p>
            </div>
          ) : records.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 px-6 text-center gap-1.5">
              <RotateCcw className="h-7 w-7 text-muted-foreground/60" />
              <p className="font-medium text-sm text-muted-foreground">
                {t("No deleted records available to restore.")}
              </p>
              <p className="text-xs text-muted-foreground">
                {t("Deleted applications from the last 90 days will appear here.")}
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-10">
                    <Checkbox
                      checked={allSelected}
                      onCheckedChange={(checked) => toggleSelectAll(Boolean(checked))}
                      aria-label="Select all deleted records"
                    />
                  </TableHead>
                  <TableHead className="font-semibold">{t("Company")}</TableHead>
                  <TableHead className="font-semibold">{t("Job Title")}</TableHead>
                  <TableHead className="font-semibold">{t("Applied Date")}</TableHead>
                  <TableHead className="font-semibold">{t("Status")}</TableHead>
                  <TableHead className="font-semibold">{t("Deleted On")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {records.map((record) => {
                  const isChecked = selectedIds.includes(record.id);
                  return (
                    <TableRow
                      key={record.id}
                      className="cursor-pointer"
                      onClick={() => toggleRow(record.id, !isChecked)}
                    >
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          checked={isChecked}
                          onCheckedChange={(checked) => toggleRow(record.id, Boolean(checked))}
                          aria-label={`Select ${record.name || "application"} - ${record.job_title}`}
                        />
                      </TableCell>
                      <TableCell className="font-medium">
                        {record.name || "Unknown Company"}
                      </TableCell>
                      <TableCell>{record.job_title}</TableCell>
                      <TableCell>{formatDate(record.applied_date)}</TableCell>
                      <TableCell>
                        <StatusBadge status={record.current_status} />
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col leading-tight">
                          <span className="text-xs font-medium">{formatDate(record.deleted_at)}</span>
                          <span className="text-[11px] text-muted-foreground">
                            {record.days_remaining}d left
                          </span>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </div>

        <DialogFooter className="flex items-center justify-between sm:justify-between gap-3 pt-2">
          <span className="text-xs text-muted-foreground">
            {selectedIds.length > 0
              ? `${selectedIds.length} ${t("selected")}`
              : `${records.length} ${t("available")}`}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={restoring}>
              {t("Cancel")}
            </Button>
            <Button
              onClick={handleRestoreSelected}
              disabled={selectedIds.length === 0 || restoring || !tableReady}
              className="bg-gradient-to-r from-blue-600 to-purple-600 text-white hover:from-blue-700 hover:to-purple-700"
            >
              {restoring ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  {t("Restoring...")}
                </>
              ) : (
                <>
                  <RotateCcw className="h-4 w-4 mr-2" />
                  {t("Restore")}
                </>
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
