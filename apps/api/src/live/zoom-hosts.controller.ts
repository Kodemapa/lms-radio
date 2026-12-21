import { Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { maskEmail, type ZoomHostsReport, type ZoomHostStatus } from '@obgyn/types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AppConfigService } from '../config/app-config.service';
import { ZoomBookingService } from './zoom-booking.service';
import { ZOOM_COORDINATION, type ZoomCoordination } from './zoom-coordination';
import { ZoomCheckError, ZoomClient } from './zoom.client';

/**
 * Admin diagnostics for the Zoom setup: which hosts are configured, whether their app
 * credentials are complete, their upcoming bookings and, with `?check=true`, what Zoom itself
 * reports about each user's licence (Basic/Licensed, Webinars add-on and capacity).
 */
@ApiTags('admin live')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
@Controller('admin/live/zoom-hosts')
export class ZoomHostsController {
  constructor(
    private readonly zoom: ZoomClient,
    private readonly bookings: ZoomBookingService,
    private readonly config: AppConfigService,
    @Inject(ZOOM_COORDINATION) private readonly coordination: ZoomCoordination,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Configured Zoom hosts, their bookings and (check=true) their licences as Zoom reports them' })
  @ApiQuery({ name: 'check', required: false, type: Boolean })
  async report(@Query('check') check?: string): Promise<ZoomHostsReport> {
    let provider: ZoomHostsReport['provider'] = null;
    try {
      provider = this.zoom.provider();
    } catch {
      provider = null;
    }
    const upcoming = await this.bookings.upcoming();
    const hosts = provider === 'MOCK' ? this.zoom.bookableHosts('MOCK') : this.zoom.hosts();
    const rows: ZoomHostStatus[] = [];
    for (const host of hosts) {
      rows.push({
        key: host.key,
        label: host.label,
        user: maskEmail(host.user) ?? `${host.user.slice(0, 4)}…`,
        formats: host.formats,
        meetingCapacity: host.meetingCapacity,
        webinarCapacity: host.webinarCapacity,
        ready: !!host.account,
        accountRef: host.account ? host.account.accountId.slice(-4) : null,
        upcomingBookings: upcoming.get(host.key) ?? 0,
        check: check === 'true' && host.account ? await this.check(host) : null,
      });
    }
    return { provider, coordination: this.coordination.kind, bufferMin: this.config.get('ZOOM_BOOKING_BUFFER_MIN') ?? 10, hosts: rows };
  }

  private async check(host: Parameters<ZoomClient['checkHost']>[0]): Promise<NonNullable<ZoomHostStatus['check']>> {
    try {
      const found = await this.zoom.checkHost(host);
      const problems: string[] = [];
      if (!found.licensed) problems.push('Basic (free) user: meetings end after 40 minutes. Assign a licence in Zoom.');
      if (host.formats.includes('WEBINAR') && !found.webinar) problems.push('Configured for webinars, but Zoom reports no Webinars licence on this user.');
      if (host.webinarCapacity && found.webinarCapacity && host.webinarCapacity > found.webinarCapacity) {
        problems.push(`Webinar capacity configured as ${host.webinarCapacity}, Zoom reports ${found.webinarCapacity}.`);
      }
      // The same calendar read scheduling does: a recurring meeting or webinar with no fixed
      // time blocks every booking on this host (it may start at any moment).
      const floating = await this.zoom.floatingEntries(host).catch(() => null);
      if (floating === null) {
        problems.push('The host’s Zoom calendar could not be read, so classes can’t be booked on it. See the API log for the Zoom call that failed.');
      } else if (floating.meetings + floating.webinars > 0) {
        problems.push(
          `This Zoom user has ${floating.meetings} recurring meeting(s) and ${floating.webinars} recurring webinar(s) with no fixed time. ` +
            'They can be started at any moment, so the LMS will not book classes on this user. Give those a fixed schedule or delete them in Zoom ' +
            '(only if they are no longer needed), or use a Zoom user dedicated to the LMS.',
        );
      }
      return { ok: problems.length === 0, ...found, problems };
    } catch (error) {
      return { ok: false, licensed: null, webinar: null, webinarCapacity: null, meetingCapacity: null, problems: [checkProblem(error)] };
    }
  }
}

/** The diagnostics' words for a failed check: what is wrong and what to change. */
export function checkProblem(error: unknown): string {
  const reason = error instanceof ZoomCheckError ? error.reason : 'other';
  const status = error instanceof ZoomCheckError && error.status ? ` (Zoom answered ${error.status})` : '';
  switch (reason) {
    case 'network':
      return 'Zoom could not be reached from the API server (no internet, a proxy or a firewall blocks zoom.us).';
    case 'credentials':
      return `Zoom refused the app credentials${status}. Check the Account ID, Client ID and Client Secret of the Server-to-Server OAuth app (no spaces or quotes), and that the app is Activated.`;
    case 'user':
      return `Zoom has no such user in this account${status}. The host email must be a user of the same Zoom account as the app.`;
    case 'userScope':
      return `The app may not read Zoom users${status}. Add the scope user:read:user:admin to the Server-to-Server OAuth app (only this check needs it).`;
    case 'settingsScope':
      return `The app may not read user settings${status}. Add the scope user:read:settings:admin to the Server-to-Server OAuth app (only this check needs it).`;
    default:
      return `The check failed${status}. See the API log for the Zoom call that failed.`;
  }
}
