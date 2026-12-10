import { registerDecorator, type ValidationOptions } from 'class-validator';
import { isValidDateOnly } from '../utils/wib-date.util.js';

// Memastikan nilai adalah tanggal NYATA berformat YYYY-MM-DD (tanpa jam).
// Pemakaian: @IsDateOnly() readonly departureDate: string;
export function IsDateOnly(validationOptions?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isDateOnly',
      target: object.constructor,
      propertyName,
      options: {
        message: 'Tanggal harus berformat YYYY-MM-DD dan berupa tanggal yang valid',
        ...validationOptions,
      },
      validator: {
        validate: (value: unknown) => typeof value === 'string' && isValidDateOnly(value),
      },
    });
  };
}
