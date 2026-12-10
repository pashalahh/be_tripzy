import { UserRole } from '../../user/enums/user-role.enum.js';

// Isi (payload) token JWT
export interface JwtPayload {
  sub: string; // id user
  email: string;
  role: UserRole;
}
