import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreatePropertyDto } from './create-property.dto';
import { UpdatePropertyDto } from './update-property.dto';
import { UpdatePropertySettingsDto } from './update-property-settings.dto';

type TimeDto = { checkInTime?: string; checkOutTime?: string };
type DtoClass =
  | typeof CreatePropertyDto
  | typeof UpdatePropertyDto
  | typeof UpdatePropertySettingsDto;

/** Same steps as the global ValidationPipe({ transform: true }). */
async function check(dto: DtoClass, body: Record<string, unknown>) {
  const instance = plainToInstance(dto, body) as TimeDto;
  const errors = await validate(instance as object);
  return {
    instance,
    fields: errors.map((error) => error.property),
  };
}

describe('property check-in / check-out time validation', () => {
  const create = { name: 'Hotel' };

  it.each([
    ['CreatePropertyDto', CreatePropertyDto, create],
    ['UpdatePropertyDto', UpdatePropertyDto, {}],
    ['UpdatePropertySettingsDto', UpdatePropertySettingsDto, {}],
  ] as Array<[string, DtoClass, Record<string, unknown>]>)(
    '%s keeps HH:mm, trims seconds and rejects anything else',
    async (_name, dto, base) => {
      const ok = await check(dto, {
        ...base,
        checkInTime: '15:00',
        checkOutTime: ' 11:30:00 ',
      });
      expect(ok.fields).toEqual([]);
      expect(ok.instance.checkInTime).toBe('15:00');
      expect(ok.instance.checkOutTime).toBe('11:30');

      for (const bad of ['3pm', '24:00', '9:00', '15:00:00:00', '']) {
        const result = await check(dto, { ...base, checkInTime: bad });
        expect(result.fields).toContain('checkInTime');
      }
    },
  );

  it('leaves the times optional', async () => {
    expect((await check(UpdatePropertySettingsDto, {})).fields).toEqual([]);
    expect((await check(CreatePropertyDto, create)).fields).toEqual([]);
  });
});
