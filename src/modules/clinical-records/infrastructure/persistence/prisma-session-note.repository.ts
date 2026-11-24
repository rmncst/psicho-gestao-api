import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service';
import type { SessionNoteRepository } from '../../domain/clinical.repository';
import { SessionNote } from '../../domain/session-note.entity';
import { ClinicalCipher } from '../crypto/clinical-cipher';

const noteAad = (id: string) => `session_note:${id}`;
const addendumAad = (id: string) => `note_addendum:${id}`;

@Injectable()
export class PrismaSessionNoteRepository implements SessionNoteRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: ClinicalCipher,
  ) {}

  async findByAppointment(tenantId: string, appointmentId: string): Promise<SessionNote | null> {
    const row = await this.prisma.db.sessionNote.findFirst({
      where: { tenantId, appointmentId },
      include: { addenda: { orderBy: { createdAt: 'asc' } } },
    });
    if (!row) return null;
    const addenda = await Promise.all(
      row.addenda.map(async (a) => ({
        id: a.id,
        authorId: a.authorId,
        createdAt: a.createdAt,
        content: await this.cipher.decrypt(tenantId, a.contentEncrypted, addendumAad(a.id)),
      })),
    );
    return SessionNote.restore({
      id: row.id,
      tenantId: row.tenantId,
      appointmentId: row.appointmentId,
      patientId: row.patientId,
      authorId: row.authorId,
      status: row.status,
      template: row.template,
      content: await this.cipher.decrypt(tenantId, row.contentEncrypted, noteAad(row.id)),
      signedAt: row.signedAt,
      addenda,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }

  async save(note: SessionNote): Promise<void> {
    const db = this.prisma.db;
    const newAddenda = note.pullNewAddenda();
    const existing = await db.sessionNote.findUnique({ where: { id: note.id }, select: { status: true } });
    // A signed row is never rewritten (a DB trigger enforces it too); only addenda are appended.
    if (existing?.status !== 'SIGNED') {
      const data = {
        status: note.status,
        template: note.template,
        contentEncrypted: await this.cipher.encrypt(note.tenantId, note.content, noteAad(note.id)),
        signedAt: note.signedAt,
      };
      await db.sessionNote.upsert({
        where: { id: note.id },
        create: {
          id: note.id, tenantId: note.tenantId, appointmentId: note.appointmentId, patientId: note.patientId,
          authorId: note.authorId, createdAt: note.createdAt, ...data,
        },
        update: data,
      });
    }
    for (const a of newAddenda) {
      await db.noteAddendum.create({
        data: {
          id: a.id, tenantId: note.tenantId, sessionNoteId: note.id, authorId: a.authorId, createdAt: a.createdAt,
          contentEncrypted: await this.cipher.encrypt(note.tenantId, a.content, addendumAad(a.id)),
        },
      });
    }
  }
}
