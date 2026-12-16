import { Controller, Get, NotFoundException, Param, ParseUUIDPipe, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { type Request, type Response } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { sendStored } from '../storage/send-stored';
import { StorageService } from '../storage/storage.service';

/**
 * Public images only (instructor thumbnails). Learner uploads, videos, PDFs
 * and DICOM are never served here; they go through the signed media gateway.
 */
@ApiTags('files')
@SkipThrottle()
@Controller('files')
export class FilesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  @Get(':id')
  async image(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: Request, @Res() res: Response): Promise<void> {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id } });
    if (!asset || asset.kind !== 'IMAGE' || !asset.isPublic || asset.status !== 'READY') {
      throw new NotFoundException();
    }

    // Streamed by the API: the public link is /files/<id>, never a storage address.
    await sendStored(this.storage, req, res, this.storage.readTarget(asset.storageKey), {
      'Content-Type': asset.mimeType,
      'Cache-Control': 'public, max-age=86400',
    });
  }
}
