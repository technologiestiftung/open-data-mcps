import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import { createServer } from 'node:http';
import { DataFetcher } from '../data-fetcher.ts';
import { USER_AGENT } from '../user-agent.ts';
import * as XLSX from 'xlsx';

// Helper functions to create test buffers
function createValidXlsxBuffer(): Buffer {
  const data = [
    { Name: 'Alice', Age: 30 },
    { Name: 'Bob', Age: 25 },
  ];
  const worksheet = XLSX.utils.json_to_sheet(data);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Sheet1');
  const xlsxBuffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  return Buffer.from(xlsxBuffer);
}

function createEmptySheetXlsxBuffer(): Buffer {
  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.aoa_to_sheet([]);
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Sheet1');
  const xlsxBuffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  return Buffer.from(xlsxBuffer);
}

function createHeadersOnlyXlsxBuffer(): Buffer {
  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.aoa_to_sheet([['Name', 'Age']]);
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Sheet1');
  const xlsxBuffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  return Buffer.from(xlsxBuffer);
}

function createCorruptedBuffer(): Buffer {
  // Create a buffer that looks like a ZIP/XLSX but is invalid
  return Buffer.from([
    0x50, 0x4b, 0x03, 0x04, 0x00, 0x00, 0x00, 0x00, 0x99, 0x42,
  ]);
}

function createOldXlsBuffer(): Buffer {
  // Create a buffer with XLS/BIFF signature
  return Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
}

describe('DataFetcher.parseExcel', () => {
  const fetcher = new DataFetcher();

  it('should parse valid xlsx file correctly', async () => {
    const buffer = createValidXlsxBuffer();
    // Access private method through type assertion
    const result = await (fetcher as any).parseExcel(buffer, 'xlsx');

    expect(result.error).toBeUndefined();
    expect(result.rows).toHaveLength(2);
    expect(result.columns).toEqual(['Name', 'Age']);
    expect(result.totalRows).toBe(2);
    expect(result.format).toBe('XLSX');
    expect(result.rows[0]).toEqual({ Name: 'Alice', Age: 30 });
    expect(result.rows[1]).toEqual({ Name: 'Bob', Age: 25 });
  });

  it('should handle empty sheet with descriptive error', async () => {
    const buffer = createEmptySheetXlsxBuffer();
    const result = await (fetcher as any).parseExcel(buffer, 'xlsx');

    expect(result.error).toBe(
      'Excel file appears to be empty or has no headers',
    );
    expect(result.rows).toHaveLength(0);
    expect(result.totalRows).toBe(0);
  });

  it('should handle headers-only sheet with descriptive error', async () => {
    const buffer = createHeadersOnlyXlsxBuffer();
    const result = await (fetcher as any).parseExcel(buffer, 'xlsx');

    expect(result.error).toBe(
      'Excel file appears to be empty or has no data rows',
    );
    expect(result.rows).toHaveLength(0);
    expect(result.totalRows).toBe(0);
  });

  it('should handle corrupted buffer with descriptive error', async () => {
    const buffer = createCorruptedBuffer();
    const result = await (fetcher as any).parseExcel(buffer, 'xlsx');

    expect(result.error).toMatch(/Could not parse Excel file/);
    expect(result.error).toMatch(/possibly corrupted/);
    expect(result.rows).toHaveLength(0);
  });

  it('should handle old .xls binary format with specific error', async () => {
    const buffer = createOldXlsBuffer();
    const result = await (fetcher as any).parseExcel(buffer, 'xls');

    expect(result.error).toMatch(/Could not parse Excel file/);
    expect(result.rows).toHaveLength(0);
  });

  it('should handle file with no sheets', async () => {
    // Create a workbook with no sheets
    const workbook = XLSX.utils.book_new();
    let buffer: Buffer;
    try {
      const xlsxBuffer = XLSX.write(workbook, {
        type: 'buffer',
        bookType: 'xlsx',
      });
      buffer = Buffer.from(xlsxBuffer);
    } catch {
      // If XLSX.write throws on empty workbook, parseExcel should handle empty/invalid buffer
      buffer = Buffer.from('');
    }

    const result = await (fetcher as any).parseExcel(buffer, 'xlsx');

    expect(result.error).toBeDefined();
    expect(result.rows).toHaveLength(0);
  });
});

describe('DataFetcher.fetchResource', () => {
  let baseUrl: string;
  let userAgent: string | undefined;
  const server = createServer((request, response) => {
    userAgent = request.headers['user-agent'];
    if (request.url === '/sparse.xlsx') {
      const workbook = XLSX.utils.book_new();
      const worksheet = XLSX.utils.aoa_to_sheet([
        ['Name', undefined, 'Age'],
        ['Alice', 'unlabelled', 30],
      ]);
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Sheet1');
      response.setHeader(
        'content-type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      response.end(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
    } else if (request.url === '/data.xlsx') {
      response.setHeader(
        'content-type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      response.end(createValidXlsxBuffer());
    } else {
      response.setHeader('content-type', 'text/csv');
      response.end('Name,Age\nAlice,30\nBob,25\n');
    }
  });

  beforeAll(async () => {
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('HTTP test server did not bind to a TCP port');
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  it('omits cells without a header when parsing XLSX over HTTP', async () => {
    const fetcher = new DataFetcher({ useBrowserAutomation: false });
    const result = await fetcher.fetchResource(
      `${baseUrl}/sparse.xlsx`,
      'xlsx',
    );

    expect(result.error).toBeUndefined();
    expect(result.rows).toEqual([{ Name: 'Alice', Age: 30 }]);
  });

  it.each([
    { extension: 'csv', format: 'CSV', ages: ['30', '25'] },
    { extension: 'xlsx', format: 'XLSX', ages: [30, 25] },
  ])(
    'downloads and parses $format over HTTP',
    async ({ extension, format, ages }) => {
      const fetcher = new DataFetcher({ useBrowserAutomation: false });
      const result = await fetcher.fetchResource(
        `${baseUrl}/data.${extension}`,
        extension,
      );

      expect(result.error).toBeUndefined();
      expect(result.format).toBe(format);
      expect(result.columns).toEqual(['Name', 'Age']);
      expect(result.totalRows).toBe(2);
      expect(result.rows).toEqual([
        { Name: 'Alice', Age: ages[0] },
        { Name: 'Bob', Age: ages[1] },
      ]);
      expect(userAgent).toBe(USER_AGENT);
    },
  );
});
