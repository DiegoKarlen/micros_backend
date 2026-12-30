import type { ExportTripsQuery, TripSummary } from '@micros/shared';
import { dateInZone, timeInZone } from '../lib/dates';
import { spreadsheet, XLSX_TYPE, type SheetColumn } from '../lib/spreadsheet';
import type { CompanyRepository } from '../repositories/company.repository';
import { companyScopeOf, type Access } from './permission.service';
import type { TripService } from './trip.service';

/** De a cuántos viajes se piden al historial para armar el Excel. */
export const EXPORT_PAGE_SIZE = 500;

export interface ExportFile {
  filename: string;
  contentType: string;
  content: Buffer;
}

export interface ExportService {
  /** H-07: el historial filtrado, todo, en Excel. Las horas, en la zona de la empresa. */
  trips(access: Access, query: ExportTripsQuery): Promise<ExportFile>;
}

const DIRECTIONS: Record<TripSummary['direction'], string> = { OUTBOUND: 'Ida', RETURN: 'Vuelta' };
const STATUSES: Record<TripSummary['status'], string> = {
  IN_PROGRESS: 'En curso',
  FINISHED: 'Terminado',
  CANCELED: 'Cancelado',
  AUTO_CLOSED: 'Cerrado solo',
};

export function tripColumns(timeZone: string): SheetColumn<TripSummary>[] {
  const time = (iso: string | null) => (iso === null ? '' : timeInZone(new Date(iso), timeZone));
  return [
    { header: 'Fecha', width: 12, value: (trip) => trip.date },
    { header: 'Recorrido', width: 28, value: (trip) => trip.route.name },
    { header: 'Sentido', width: 9, value: (trip) => DIRECTIONS[trip.direction] },
    { header: 'Estado', width: 14, value: (trip) => STATUSES[trip.status] },
    { header: 'Salió', width: 8, value: (trip) => time(trip.startedAt) },
    { header: 'Terminó', width: 9, value: (trip) => time(trip.finishedAt) },
    { header: 'Conductor', width: 24, value: (trip) => `${trip.driver.firstName} ${trip.driver.lastName}` },
    { header: 'Vehículo', width: 12, value: (trip) => trip.vehicle.licensePlate },
    { header: 'Subieron', width: 10, value: (trip) => trip.passengers.boarded },
    { header: 'No estaban', width: 11, value: (trip) => trip.passengers.noShow },
    { header: 'No viajaban', width: 12, value: (trip) => trip.passengers.notRiding },
    { header: 'Sin marcar', width: 11, value: (trip) => trip.passengers.unmarked },
  ];
}

/** `viajes-2026-12-01-a-2026-12-16.xlsx`; sin fechas, con el día en que se bajó. */
export function tripsFilename(query: Pick<ExportTripsQuery, 'from' | 'to'>, today: string): string {
  const range = [query.from, query.to].filter(Boolean).join('-a-') || today;
  return `viajes-${range}.xlsx`;
}

export function createExportService(deps: {
  trips: TripService;
  companies: CompanyRepository;
  clock: () => Date;
}): ExportService {
  const { trips, companies, clock } = deps;
  return {
    async trips(access, query) {
      const { timeZone } = (await companies.findCurrent(companyScopeOf(access)))!;
      const rows: TripSummary[] = [];
      for (let page = 1; ; page++) {
        const { data } = await trips.list(access, { ...query, page, pageSize: EXPORT_PAGE_SIZE });
        rows.push(...data);
        // Una página incompleta es la última.
        if (data.length < EXPORT_PAGE_SIZE) break;
      }
      return {
        filename: tripsFilename(query, dateInZone(clock(), timeZone)),
        contentType: XLSX_TYPE,
        content: await spreadsheet('Viajes', tripColumns(timeZone), rows),
      };
    },
  };
}
