import axiosInstance from '@/lib/axios';
import { AuthUser } from '@/store/use-auth-store';

interface LoginDto {
  hotelSlug: string;
  username: string;
  password: string;
}

interface RegisterDto {
  hotelName: string;
  hotelSlug: string;
  ownerName: string;
  username: string;
  password: string;
  phone?: string;
}

export interface AuthResponse {
  user: AuthUser;
  // refreshToken is no longer in body — stored in httpOnly cookie by backend
}

/** Returned by POST /auth/login when the account has 2FA enabled (no cookies are set yet). */
export interface TwoFactorChallenge {
  requires2FA: true;
  challengeToken: string;
}

export type LoginResponse = AuthResponse | TwoFactorChallenge;

export interface RegisterResponse {
  waitingApproval: boolean;
  message: string;
}

export const isTwoFactorChallenge = (payload: LoginResponse | null | undefined): payload is TwoFactorChallenge =>
  !!payload && 'requires2FA' in payload && payload.requires2FA === true;

export const authService = {
  login: (payload: LoginDto) => axiosInstance.post<LoginResponse>('/auth/login', payload),
  loginWithTwoFactor: (payload: { challengeToken: string; code: string }) =>
    axiosInstance.post<AuthResponse>('/auth/2fa/login', payload),
  register: (payload: RegisterDto) => axiosInstance.post<RegisterResponse>('/auth/register', payload),
  logout: () => axiosInstance.post('/auth/logout'),
};
