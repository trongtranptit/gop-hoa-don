# Gộp hóa đơn HTML → A4

Web tool tĩnh (HTML + JS thuần, không cần server, không build) để gộp nhiều file hóa đơn `.html`
thành **một file HTML duy nhất**, mỗi hóa đơn nằm trên **một trang A4 riêng**. In ra giấy hoặc lưu PDF trực tiếp.

Mọi xử lý diễn ra trên trình duyệt của bạn: file hóa đơn **không được tải lên đâu cả**.

## Tính năng

- Chọn cả **thư mục** (hoặc kéo thả thư mục / nhiều file) chứa hóa đơn.
- Ảnh (logo, chữ ký, QR…) và file CSS đi kèm trong thư mục được **nhúng thẳng** vào file gộp (data URI), nên file xuất ra mở ở đâu cũng đủ.
- CSS của mỗi hóa đơn được **cô lập** (tiền tố `#inv-N`), hóa đơn này không làm vỡ giao diện hóa đơn khác.
- Mỗi trang hóa đơn là một khung 210 × 297 mm, có ngắt trang (`break-after: page`).
- **Hóa đơn nhiều trang** trong cùng một file `.html` được tách thành nhiều tờ A4, nhận biết theo:
  - **VNPT: mỗi thẻ `div` có `class="VATTEMP"` là đầu một trang mới**, kể cả khi các thẻ này lồng vào nhau; trang bị script ẩn đi (`display:none`) được hiện lại;
  - khung trang quen thuộc khác (`.pagecurrent`, `.invoice-page`, `.page`…), cần từ 2 khung trở lên;
  - dấu ngắt trang trong CSS hoặc thuộc tính `style` (`page-break-before/after: always`, `break-before/after: page`), kể cả trong `@media print`.
  Các trang của cùng một hóa đơn được thu nhỏ cùng một tỷ lệ; danh sách file hiện nhãn "N trang".
- **In 2 mặt không lẫn hóa đơn**: tự thêm trang trắng (khi in ra là tờ trắng hoàn toàn, chỉ hiện nhãn khi xem trước). Chọn một trong 3 chế độ:
  - *Mọi hóa đơn có số trang lẻ (kể cả 1 trang)* (mặc định): mỗi hóa đơn nằm trên tờ giấy riêng.
  - *Chỉ hóa đơn nhiều trang có số trang lẻ*: hóa đơn nhiều trang luôn bắt đầu ở mặt trước của tờ mới và được bù 1 trang trắng ở cuối nếu số trang lẻ; hóa đơn 1 trang vẫn in chung tờ với nhau (tiết kiệm giấy).
  - *Không thêm*.
- Tùy chọn **tự thu nhỏ** hóa đơn quá dài/quá rộng cho vừa đúng 1 trang.
- Sắp xếp theo tên (A→Z, Z→A, sắp xếp số tự nhiên: `HD_2` trước `HD_10`), đổi thứ tự, bỏ bớt từng file.
- Tải về file HTML gộp, hoặc **In / Lưu PDF** ngay.
- Sửa thẻ tự đóng kiểu XHTML (`<div ... />`, `<span ... />`) thành thẻ đóng mở đầy đủ, để cấu trúc trang không bị lồng sai.
- Loại bỏ `<script>` và các thuộc tính `on*=` trong hóa đơn để file gộp an toàn và ổn định.

## Cách dùng

1. Mở trang web → **Chọn thư mục** chứa hóa đơn (hoặc kéo thả vào khung).
2. Kiểm tra thứ tự, chỉnh lề trang nếu cần.
3. Bấm **Gộp & xem trước**.
4. **Tải file HTML** hoặc **In / Lưu PDF**.

Khi in, trong hộp thoại in nên chọn:
- Khổ giấy: **A4**
- Lề: **Không có (None)**, vì công cụ đã tự chừa lề
- Bật **Đồ họa nền (Background graphics)** để giữ màu nền, con dấu

## Chạy trên máy

Không cần cài gì. Chỉ cần một web server tĩnh bất kỳ:

```bash
python3 -m http.server 8000
# mở http://localhost:8000
```

> Mở trực tiếp `index.html` bằng `file://` có thể khiến phần xem trước không đo được kích thước trên một số trình duyệt, nên hãy dùng server như trên hoặc bản trên GitHub Pages.

Thư mục `samples/hoa-don` chứa vài hóa đơn mẫu để thử, `samples/hoa-don-nhieu-trang` chứa hóa đơn nhiều trang.

## Đưa lên mạng miễn phí với GitHub Pages

1. Push code lên GitHub (repo public, hoặc private nếu tài khoản có gói hỗ trợ Pages).
2. Vào repo → **Settings** → **Pages**.
3. Ở **Build and deployment** → **Source**: chọn **Deploy from a branch**, Branch: `main`, thư mục `/ (root)` → **Save**.
4. Sau khoảng 1 phút, trang chạy tại: `https://<tên-tài-khoản>.github.io/<tên-repo>/`

Muốn dùng tên miền riêng: thêm file `CNAME` chứa tên miền, rồi trỏ DNS theo hướng dẫn của GitHub Pages.

## Kiểm soát phiên bản

Góc phải trên cùng của trang hiện **Phiên bản: `dd/mm/yyyy hh:mm` · `mã commit`**, tức thời điểm GitHub Pages deploy xong (giờ Việt Nam) và commit đang chạy. Rê chuột vào để xem nội dung commit, bấm mã commit để mở trên GitHub.

- Thông tin lấy tự động từ GitHub Deployments API, không cần sửa tay mỗi lần deploy.
- Khi bản mới đang deploy dở, trang hiện *"đang deploy bản mới…"* và tự kiểm tra lại sau ít giây.
- Nếu thông tin đã là bản mới mà giao diện vẫn cũ, nhấn **Ctrl + F5** (Mac: **Cmd + Shift + R**) để tải lại.
- File HTML gộp xuất ra cũng ghi phiên bản công cụ trong thẻ `<meta name="generator">`.

## Cấu trúc

```
index.html   giao diện
style.css    giao diện
app.js       toàn bộ logic gộp
version.js   hiện phiên bản đang deploy (ngày giờ phút + commit)
samples/     hóa đơn mẫu
.nojekyll    để GitHub Pages phục vụ file nguyên trạng
```

## Giới hạn đã biết

- Hóa đơn **dựng nội dung bằng JavaScript** (nội dung trống khi tắt JS) sẽ không hiển thị, vì script bị loại bỏ.
- `@import` trong CSS không được xử lý; `<link>` CSS từ CDN (http/https) được giữ nguyên dưới dạng link.
- Thu nhỏ dùng thuộc tính CSS `zoom`, hỗ trợ trên Chrome, Edge, Safari và Firefox ≥ 126.
- Mỗi trang hóa đơn được ép vào đúng 1 tờ A4. Hóa đơn dài nhưng **không có** dấu ngắt trang nào sẽ được thu nhỏ vào 1 tờ; nếu tắt "tự thu nhỏ", phần vượt khổ sẽ bị cắt.
- Tắt tùy chọn "Tách hóa đơn nhiều trang" để quay về cách cũ: mỗi file đúng 1 tờ.
