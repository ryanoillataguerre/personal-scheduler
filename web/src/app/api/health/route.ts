import { NextResponse } from 'next/server';

// Answers for the web app alone, without asking the backend, so each
// container's health check reports on that container.
export async function GET() {
  return NextResponse.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
}
