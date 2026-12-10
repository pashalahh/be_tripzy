import { createParamDecorator, type ExecutionContext } from '@nestjs/common';

// Mengambil data user (payload JWT) dari request.
// Pemakaian: someMethod(@CurrentUser() user: JwtPayload)
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext) => {
    const request = context.switchToHttp().getRequest();
    return request.user;
  },
);
