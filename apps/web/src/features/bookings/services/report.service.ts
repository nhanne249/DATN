import axiosInstance from '@/lib/axios';

export type CsvCell = string | number | boolean | null | undefined;

export interface CsvSection {
  title?: string;
  headers: string[];
  rows: CsvCell[][];
}

export function escapeCsvCell(value: CsvCell): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  const needsFormulaGuard = /^[=+\-@\t\r]/.test(str) && !/^-?\d+(\.\d+)?$/.test(str);
  const safe = needsFormulaGuard ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCsvContent(sections: CsvSection[]): string {
  const lines: string[] = [];
  sections.forEach((section, index) => {
    if (index > 0) {
      lines.push('');
    }
    if (section.title) {
      lines.push(escapeCsvCell(section.title));
    }
    lines.push(section.headers.map(escapeCsvCell).join(','));
    section.rows.forEach((row) => {
      lines.push(row.map(escapeCsvCell).join(','));
    });
  });
  return '\uFEFF' + lines.join('\r\n');
}

export function downloadCsvReport(filename: string, sections: CsvSection[]): void {
  const csv = buildCsvContent(sections);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(url);
}

export const reportService = {
  getMonthlyReport: (propertyId: string, year: string) =>
    axiosInstance.get(`/reports/monthly?propertyId=${propertyId}&year=${year}`),

  getReportSummary: (propertyId: string, startDate: string, endDate: string) =>
    axiosInstance.get(`/reports/summary?propertyId=${propertyId}&startDate=${startDate}&endDate=${endDate}`),

  exportRevenueReport: (propertyId: string, startDate: string, endDate: string) =>
    axiosInstance.get(`/reports/export/revenue?propertyId=${propertyId}&startDate=${startDate}&endDate=${endDate}`, { responseType: 'blob' }),

  getRevenueReport: (propertyId: string, startDate: string, endDate: string) =>
    axiosInstance.get(`/reports/revenue?propertyId=${propertyId}&startDate=${startDate}&endDate=${endDate}`),

  getServicesReport: (propertyId: string, startDate: string, endDate: string) =>
    axiosInstance.get(`/reports/services?propertyId=${propertyId}&startDate=${startDate}&endDate=${endDate}`),

  getOperationsReport: (propertyId: string, startDate: string, endDate: string) =>
    axiosInstance.get(`/reports/operations?propertyId=${propertyId}&startDate=${startDate}&endDate=${endDate}`),

  getPaymentsReport: (propertyId: string, startDate: string, endDate: string) =>
    axiosInstance.get(`/reports/payments?propertyId=${propertyId}&startDate=${startDate}&endDate=${endDate}`),

  getPerformanceReport: (propertyId: string, startDate: string, endDate: string) =>
    axiosInstance.get(`/reports/performance?propertyId=${propertyId}&startDate=${startDate}&endDate=${endDate}`),
};
