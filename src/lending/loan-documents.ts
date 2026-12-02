import { BadRequestException } from '@nestjs/common';
import type { DocumentKind } from './lending.schemas.js';

export const maxDocumentBytes = 2 * 1024 * 1024;

interface Upload {
  originalname: string;
  buffer: Buffer;
}

export type ApplicationFiles = Partial<Record<DocumentKind, Upload[]>>;

export function loanDocuments(files: ApplicationFiles | undefined) {
  return (['identity', 'businessPermit'] as const).map((kind) => {
    const file = files?.[kind]?.[0];
    if (
      !file ||
      file.buffer.length === 0 ||
      file.buffer.length > maxDocumentBytes
    ) {
      throw new BadRequestException(
        `Provide the ${kind} document (up to 2 MiB).`,
      );
    }

    const signatures = [
      Buffer.from('%PDF-'),
      Buffer.from([0xff, 0xd8, 0xff]),
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    ];
    const supported = signatures.some((start) =>
      file.buffer.subarray(0, start.length).equals(start),
    );
    if (!supported) {
      throw new BadRequestException('Use a PDF, JPEG, or PNG document.');
    }

    const filename =
      file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 255) || kind;
    return { kind, filename, content: file.buffer };
  });
}
