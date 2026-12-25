# ClipNest

**Tải video YouTube, TikTok về máy Windows, miễn phí, mã nguồn mở.**

Bên trái là danh sách tải, bên phải là trình duyệt YouTube / TikTok ngay trong ứng dụng: lướt tới clip nào, rê chuột lên rồi bấm **Thêm** là clip vào danh sách. Hoặc dán link vào ô trên cùng rồi nhấn Enter.

> *YouTube & TikTok downloader for Windows with a built-in browser: add clips while browsing, up to 4K, MP3 320 kbps, TikTok without watermark. Free and open source (MIT).*

![ClipNest](docs/anh-man-hinh.webp)

## Tải về

**[Tải bộ cài ClipNest cho Windows](https://github.com/haivio/ClipNest/releases/latest)** (Windows 10, 11 bản 64-bit). Ứng dụng tự báo khi có bản mới.

## Tính năng

- Trình duyệt YouTube, TikTok bên trong ứng dụng: bấm **Thêm** trên clip để đưa vào danh sách.
- Dán link clip, danh sách phát hoặc kênh: chọn những video muốn tải.
- Video MP4 tới 4K, hoặc âm thanh MP3 128 / 320 kbps.
- TikTok tải bản không logo; video H.265 được chuyển sang H.264 để máy nào cũng xem được.
- Tải 2 mục cùng lúc, xem tiến độ từng mục, dừng / tải lại.
- Thư mục lưu riêng cho YouTube và TikTok.
- Giao diện tiếng Việt, sáng / tối.

Chỉ tải video bạn có quyền tải: video của chính bạn, video được chủ sở hữu cho phép hoặc để dùng cá nhân theo đúng điều khoản của YouTube, TikTok và luật bản quyền.

## Build từ mã nguồn

Cần Node.js 20 trở lên.

```bash
npm install
npm start      # build vào dist/ rồi chạy
npm run dist   # bộ cài Windows → release/ClipNest-Setup-<version>.exe
```

Chạy với thư mục dữ liệu riêng: `set CLIPNEST_DATA=D:\tmp\clipnest-test && npm start`

Bộ tải video dùng [yt-dlp](https://github.com/yt-dlp/yt-dlp) và ffmpeg. Thư mục `shared/` là phần dùng chung giữa các ứng dụng Genio: tự cập nhật, nhớ cỡ cửa sổ, giao diện, biểu tượng shortcut khi cài.

## Giấy phép

[MIT](LICENSE). yt-dlp và ffmpeg đi kèm theo giấy phép riêng của chúng. Một sản phẩm của [Genio](https://genio.vn).
