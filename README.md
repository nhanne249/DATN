# Hệ thống quản lý khách sạn (PMS)

Monorepo (Turborepo + npm workspaces) gồm 3 ứng dụng:

| App | Công nghệ | Cổng mặc định | Vai trò |
| --- | --- | --- | --- |
| `apps/server` | NestJS 11, TypeORM, PostgreSQL | 3000 | REST API (`/api`), WebSocket, Swagger tại `/` |
| `apps/web` | Next.js 16, TanStack Query, shadcn/ui | 3001 | Dashboard cho quản trị viên và nhân viên khách sạn |
| `apps/clientpage` | Next.js 16 | 3002 | Trang giới thiệu và đặt phòng công khai của một khách sạn |

`packages/*` là cấu hình dùng chung từ template Turborepo (hiện chưa app nào dùng).

## Yêu cầu

- Node.js ≥ 20.19
- PostgreSQL ≥ 13

## Cài đặt và chạy

```sh
npm install
# tạo apps/server/.env (xem bảng bên dưới)
npm run dev          # chạy cả 3 app qua turbo
```

Chạy riêng từng app: `npm run dev -w server` / `-w web` / `-w clientpage`.

Ở môi trường dev, schema được TypeORM tự đồng bộ (`synchronize`). Lần đầu khởi động, server tạo
tài khoản quản trị `admin` (mật khẩu lấy từ `ADMIN_INITIAL_PASSWORD`, mặc định `Admin123@` khi dev).
Super admin đăng nhập với hotel slug `admin`.

### Dữ liệu mẫu

```sh
npm run db:init -w server    # ⚠️ XOÁ TOÀN BỘ database rồi tạo lại schema + dữ liệu demo
npm run seed:demo -w server  # thêm dữ liệu demo đầy đủ
```

`db:init` từ chối chạy khi `NODE_ENV=production` (trừ khi đặt `DB_INIT_FORCE=true`).

## Biến môi trường

### `apps/server/.env`

| Biến | Bắt buộc | Ghi chú |
| --- | --- | --- |
| `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_NAME` | ✔ | Kết nối PostgreSQL |
| `DB_SSL`, `DB_SSL_REJECT_UNAUTHORIZED`, `DB_SSL_CA_PATH` | | Bật SSL khi nhà cung cấp DB yêu cầu |
| `DB_SYNCHRONIZE` | | `true`/`false`; mặc định bật khi không phải production |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | ✔ | Chuỗi ngẫu nhiên ≥ 32 ký tự, hai giá trị khác nhau |
| `JWT_ACCESS_EXPIRES`, `JWT_REFRESH_EXPIRES` | | Thời hạn token (vd. `15m`, `30d`) |
| `CORS_ORIGINS` | | Danh sách origin cho phép, phân tách bằng dấu phẩy |
| `COOKIE_SECURE`, `COOKIE_SAMESITE` | | Mặc định `true` / `none`; dev qua http dùng `COOKIE_SECURE=false` |
| `TRUST_PROXY` | | Số proxy phía trước server (mặc định `1`), dùng cho rate limit theo IP |
| `UPLOAD_DIR` | | Thư mục lưu ảnh upload (mặc định thư mục tạm của hệ điều hành) |
| `ADMIN_INITIAL_PASSWORD` | Production | Mật khẩu cho tài khoản `admin` tạo lần đầu; production không có biến này sẽ sinh mật khẩu ngẫu nhiên và in ra log một lần |
| `SEED_ADMIN_PASSWORD`, `SEED_ON_START`, `DB_INIT_FORCE` | | Dùng cho script seed / db-init |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL` | | Đăng nhập Google |
| `CHANNEX_API_KEY`, `CHANNEX_SANDBOX`, `CHANNEX_WEBHOOK_SECRET`, `OTA_WEBHOOK_SECRET` | | Kết nối kênh OTA (Channex) |
| `OTA_WEBHOOK_ALLOW_UNSIGNED` | | Chỉ đặt `true` khi cần nhận webhook không ký (không khuyến nghị) |
| `AI_API_URL`, `AI_API_KEY`, `AI_MODEL` | | Trợ lý AI (API tương thích OpenAI) |
| `SWAGGER_TITLE`, `SWAGGER_DESCRIPTION`, `SWAGGER_VERSION` | | Thông tin trang Swagger |

### `apps/web` và `apps/clientpage`

| Biến | Ghi chú |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | URL của API. Bỏ trống thì gọi `/api` và Next.js proxy tới `API_PROXY_TARGET` (khuyến nghị). Chỉ đặt khi API cùng site với giao diện: phiên đăng nhập nằm trong cookie httpOnly, nên API ở site khác (vd. `server--x.code.run` so với `client--x.code.run`) biến chúng thành cookie bên thứ ba và trình duyệt chặn cookie bên thứ ba sẽ đăng xuất người dùng ngay sau khi đăng nhập |
| `API_PROXY_TARGET` | Đích proxy cho `/api/*` (mặc định `http://localhost:3000`) |
| `NEXT_PUBLIC_DEFAULT_PROPERTY_ID` | (web) khách sạn được chọn sẵn |
| `NEXT_PUBLIC_HOTEL_SLUG` | (clientpage) slug của khách sạn hiển thị |

## Kiểm tra

```sh
npm run test -w server           # unit test (Jest)
npx tsc --noEmit -p apps/server  # type-check
npm run lint -w web
```

## Docker

`Dockerfile` build cả 3 app và chạy bằng PM2 trong một container (cổng 3000–3002):

```sh
docker build -t hotel-pms .   # không truyền NEXT_PUBLIC_API_URL: giao diện gọi /api cùng origin
docker run -p 3000:3000 -p 3001:3001 -p 3002:3002 --env-file apps/server/.env \
  -v hotel-uploads:/app/apps/server/public/uploads hotel-pms
```

Container chạy với `NODE_ENV=production` và `DB_SYNCHRONIZE=true` (dự án chưa có migration).
Cần mount volume cho thư mục upload, nếu không ảnh sẽ mất mỗi lần deploy lại.
