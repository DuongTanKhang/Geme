# Quy ước SKU và nhập kho Mặt Đá Quý

Cập nhật: 27/11/2026
Phạm vi: mặt đá quý rời trong nhóm dữ liệu 759 dòng SQL cũ.
Đây là ghi chú quy tắc nghiệp vụ; các mục **Chờ xác nhận** chưa được tự áp dụng.

## Đã chốt

### Đơn vị bán

| Mã đầu SKU | Đơn vị |
| --- | --- |
| `NCT` | Carat |
| `NSG` | Gram |
| `NSC` | Viên/cái |

Mỗi sản phẩm/nhóm đá phải được gán đúng đơn vị trước khi tạo SKU.

### Cấu trúc SKU

Mẫu thành phần đã chốt:

```text
<Mã đơn vị><Mã đá><Mã chất lượng><Mã dáng><Mã size>
```

Ví dụ người dùng đưa: `NCTFN05S06`; trong ví dụ, `NCT` là bán theo carat, `05` là chất lượng 5A, `S` là dáng vuông và `06` là size.

> **Chưa tạo mã hàng loạt:** phần `FN` trong ví dụ chưa khớp với mô tả mã Garnet là `GN`. Cần chốt ví dụ đúng trước khi sinh SKU cho các dòng khác.

### Xử lý SKU trùng

- Khi mã cơ sở bị trùng, lúc nhập kho bắt buộc nhập **chiều dài và chiều rộng** để phân biệt từng món.
- Lưu cả hai số đo vào hồ sơ mặt đá; dữ liệu SQL cũ chủ yếu ghi kích thước theo mm.
- Cách mã hóa kích thước vào SKU cuối cùng chưa chốt. DB GEME yêu cầu SKU duy nhất và POS365 đang ghép hàng theo SKU; không lưu hai sản phẩm với cùng một SKU.

### Carat chưa có

- Mỗi viên có carat riêng.
- Nếu chưa cân được carat, để trường carat trống và đặt sản phẩm ở trạng thái **Bản nháp**.
- Cập nhật carat thực tế sau; không lấy kích thước dài/rộng để suy ra carat.
- Không tăng số carat tồn khi chưa có số đo.

## Trạng thái local hiện tại

- Có **27 mặt Emerald** đã được nhập trước đó, mỗi món tồn 1, có chiều dài/rộng nhưng chưa có carat.
- 27 món này hiện đã được chuyển sang **Bản nháp** ở DB local; carat vẫn trống, tồn và phiếu nhập cũ được giữ nguyên.
- SKU của 27 món vẫn đang theo mẫu cũ. Chưa đổi SKU vì các mã này đã đồng bộ POS365; đổi một bên sẽ làm lệch đối soát.
- Chưa nhập thêm loại đá nào trong lượt rà soát này. Trong 759 dòng nguồn còn **732 dòng** chưa có trong GEME local.

## Chờ người dùng xác nhận trước khi nhập tiếp

1. Mã Garnet trong ví dụ là `GN` hay `FN`; ví dụ có phải là `NCTGN05S06` không?
2. Loại đá nào trong 18 nhóm còn lại dùng `NCT`, `NSG`, hoặc `NSC`? Chỉ Emerald hiện có cấu hình `NCT` được xác nhận trong GEME.
3. Topaz London, Topaz Swiss và White Topaz dùng chung mã đá `BT` hay cần mã riêng?
4. Những hình dáng ngoài vuông `S`, chất lượng ngoài 5A `05`, và cách biểu diễn hai chiều dài/rộng trong SKU cần mã nào?
5. SQL cũ không có số tồn; không tự suy ra số lượng nhập cho 732 dòng còn lại.

Chỉ nhập dòng có đủ đơn vị, mã đá, chất lượng, dáng, size, chiều dài/rộng khi cần phân biệt và số lượng được người dùng chốt. Nếu thiếu riêng carat thì lưu carat trống và để nháp theo quy tắc trên. Với thông tin bắt buộc khác còn thiếu, dừng dòng đó để hỏi; không tự đặt mã hay số tồn.

## Đối chiếu dữ liệu nguồn

Danh sách nguồn có 759 dòng, 19 nhóm đá; toàn bộ thiếu SKU nguồn và `SizeID`. Có 738 dòng có dấu hiệu kích thước trong tên, 672 dòng có gợi ý hình dáng, 87 dòng chưa xác định được hình dáng, 39 dòng giá bán nguồn bằng 0. Tham khảo:

- [Rà soát 759 mặt đá quý](README.md)
- [Danh sách 759 sản phẩm nguồn](mat-da-quy-759-san-pham.csv)
- [Gợi ý hình dáng theo từng sản phẩm](mat-da-quy-cut-goi-y-tung-san-pham.csv)
