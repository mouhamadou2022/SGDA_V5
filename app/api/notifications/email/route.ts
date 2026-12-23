import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api/serverAuth';
import { executerEnvoiEmail } from '@/lib/services/emailSender';

export async function POST(request: Request) {
  try {
    const auth = await requireAuth(request);
    if (!auth.ok) return auth.response;
    const body = await request.json() as Record<string, unknown>;
    const result = await executerEnvoiEmail(
      {
        to: body.to,
        subject: body.subject,
        message: body.message,
        link: body.link,
        attachments: body.attachments,
        template: body.template,
        data: body.data,
        context: body.context,
      },
      {
        admin: auth.admin,
        userId: auth.ctx.userId,
        userRole: auth.ctx.role,
        aerodromeId: auth.ctx.aerodromeId,
        signal: request.signal,
      },
    );
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
