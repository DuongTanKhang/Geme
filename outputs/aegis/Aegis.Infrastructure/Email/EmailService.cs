using System.Net;
using System.Net.Mail;
using System.Globalization;
using System.Text;
using Aegis.Application.Common.Interfaces;
using Aegis.Application.Common.Models;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Aegis.Infrastructure.Email;

public sealed class EmailService : IEmailService
{
    private readonly EmailOptions _options;
    private readonly ILogger<EmailService> _logger;

    public EmailService(IOptions<EmailOptions> options, ILogger<EmailService> logger)
    {
        _options = options.Value;
        _logger = logger;
    }

    public Task SendVerifyEmailAsync(string email, string token)
    {
        var baseUrl = _options.PublicBaseUrl.TrimEnd('/');
        var verifyLink = $"{baseUrl}/auth/verify-email?token={Uri.EscapeDataString(token)}";
        var encodedLink = WebUtility.HtmlEncode(verifyLink);

        var html = $$"""
            <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#172033">
              <h2 style="color:#3157d5">Xác nhận email Aegis</h2>
              <p>Nhấn nút bên dưới để xác nhận địa chỉ email của bạn.</p>
              <p style="margin:28px 0">
                <a href="{{encodedLink}}" style="background:#3157d5;color:white;padding:12px 20px;text-decoration:none;border-radius:8px">Xác nhận email</a>
              </p>
              <p style="font-size:13px;color:#667085">Liên kết hết hạn sau 24 giờ. Nếu bạn không tạo tài khoản, hãy bỏ qua email này.</p>
            </div>
            """;

        return SendInternalAsync(email, "Xác nhận email Aegis", html, $"Xác nhận email tại: {verifyLink}");
    }

    public Task SendRegistrationOtpAsync(string email, string customerName, string otp, TimeSpan lifetime)
    {
        var safeName = string.IsNullOrWhiteSpace(customerName)
            ? "bạn"
            : WebUtility.HtmlEncode(customerName.Trim());
        var safeSupportEmail = WebUtility.HtmlEncode(_options.SupportEmail);
        var durationMinutes = Math.Max(1, (int)Math.Ceiling(lifetime.TotalMinutes));
        var duration = $"{durationMinutes} phút";
        var year = DateTime.Now.Year;
        var safeOtp = WebUtility.HtmlEncode(otp);

        var html = $$"""
            <!doctype html>
            <html lang="vi">
              <head>
                <meta charset="utf-8">
                <meta name="viewport" content="width=device-width,initial-scale=1">
                <meta name="color-scheme" content="light">
                <title>Mã xác nhận tài khoản GEME</title>
              </head>
              <body style="margin:0;padding:32px 12px;background:#F8F6F0;color:#344740;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.65">
                <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">Mã xác nhận tài khoản GEME của bạn có hiệu lực trong {{duration}}.</div>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#F8F6F0">
                  <tr><td align="center" style="padding:0 8px">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background:#FFFEFA;border:1px solid #E7E8E1;border-radius:18px;border-collapse:separate;overflow:hidden">
                      <tr><td height="14" style="height:14px;background:#174F43;font-size:1px;line-height:1px">&nbsp;</td></tr>
                      <tr><td style="padding:26px 32px 22px;border-bottom:1px solid #E7E8E1">
                        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                          <tr>
                            <td valign="middle" style="white-space:nowrap">
                              <span style="color:#B89254;font-size:25px;line-height:1">✦</span>
                              <span style="margin-left:10px;color:#12463C;font-family:Georgia,'Times New Roman',serif;font-size:28px;letter-spacing:7px;line-height:1">GEME</span>
                            </td>
                            <td align="right" valign="middle" style="color:#798780;font-size:10px;letter-spacing:1px;line-height:1.5;white-space:nowrap">NATURAL GEMSTONES · FINE JEWELRY</td>
                          </tr>
                        </table>
                      </td></tr>
                      <tr><td style="padding:34px 32px 36px">
                        <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 28px;background:#EDF3EE;border-radius:17px">
                          <tr><td style="padding:8px 15px;color:#2F6C5C;font-size:11px;font-weight:bold;letter-spacing:1.2px;white-space:nowrap">
                            <span style="color:#347564;font-size:12px">●</span>&nbsp;&nbsp;XÁC NHẬN TÀI KHOẢN
                          </td></tr>
                        </table>
                        <h1 style="margin:0 0 27px;color:#163F36;font-family:Georgia,'Times New Roman',serif;font-size:32px;font-weight:normal;line-height:1.25">Xác nhận email của bạn</h1>
                        <p style="margin:0 0 18px;color:#334740;font-size:16px">Chào {{safeName}},</p>
                        <p style="margin:0 0 12px;color:#53635D;font-size:15px">Cảm ơn bạn đã tạo tài khoản GEME. Nhập mã bên dưới tại màn hình đăng ký để hoàn tất xác nhận email.</p>

                        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:26px 0 24px;background:#F1F5F0;border:1px solid #D8E4DC;border-radius:12px;border-collapse:separate">
                          <tr><td align="center" style="padding:23px 12px 8px;color:#71817A;font-size:11px;letter-spacing:2px">MÃ XÁC NHẬN CỦA BẠN</td></tr>
                          <tr><td align="center" style="padding:0 12px 24px;color:#12463C;font-family:Arial,Helvetica,sans-serif;font-size:42px;font-weight:bold;letter-spacing:12px;line-height:1.45;white-space:nowrap">{{safeOtp}}</td></tr>
                        </table>

                        <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 30px">
                          <tr>
                            <td valign="middle" style="padding-right:12px;color:#9B7B43;font-size:25px;line-height:1">◷</td>
                            <td valign="middle" style="color:#59665F;font-size:14px;line-height:1.5">Mã có hiệu lực trong <strong style="color:#354A42">{{duration}}</strong> và chỉ dùng một lần.</td>
                          </tr>
                        </table>

                        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#FBF8F0;border:1px solid #EBE4D5;border-radius:10px;border-collapse:separate">
                          <tr>
                            <td width="64" align="center" valign="middle" style="padding:20px 8px;color:#9B7B43;font-size:28px;line-height:1">◇</td>
                            <td valign="middle" style="padding:18px 16px 18px 0">
                              <p style="margin:0 0 6px;color:#3B4B44;font-size:14px;font-weight:bold">Giữ mã xác nhận an toàn</p>
                              <p style="margin:0;color:#67746E;font-size:13px;line-height:1.6">Không chia sẻ mã này với bất kỳ ai. GEME sẽ không yêu cầu bạn đọc mã xác nhận qua điện thoại.</p>
                            </td>
                          </tr>
                        </table>

                        <p style="margin:34px 0 27px;color:#66736D;font-size:14px">Nếu bạn không yêu cầu tạo tài khoản, hãy bỏ qua email này.</p>
                        <p style="margin:0;color:#344940;font-size:15px">Hẹn gặp bạn tại GEME,<br><strong>Đội ngũ GEME</strong></p>
                      </td></tr>
                      <tr><td style="padding:20px 32px 24px;border-top:1px solid #E7E8E1">
                        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                          <tr>
                            <td width="34" valign="top" style="padding-top:1px;color:#71817A;font-size:20px;line-height:1">✉</td>
                            <td valign="top" style="color:#687770;font-size:13px;line-height:1.7">
                              Cần hỗ trợ? <strong style="color:#285E50">{{safeSupportEmail}}</strong><br>
                              <span style="color:#8A948E;font-size:11px">© {{year}} GEME · More than just jewelry. It’s a story of you.</span>
                            </td>
                          </tr>
                        </table>
                      </td></tr>
                    </table>
                  </td></tr>
                </table>
              </body>
            </html>
            """;

        var greeting = string.IsNullOrWhiteSpace(customerName) ? "Chào bạn," : $"Chào {customerName.Trim()},";
        var plainText = $"""
✦ GEME
NATURAL GEMSTONES · FINE JEWELRY

XÁC NHẬN TÀI KHOẢN
Xác nhận email của bạn

{greeting}

Cảm ơn bạn đã bắt đầu câu chuyện cùng GEME.

Nhập mã bên dưới tại màn hình đăng ký để hoàn tất xác nhận email:

{otp}

◷ Mã có hiệu lực trong {duration} và chỉ dùng một lần.

◇ Giữ mã xác nhận an toàn
Không chia sẻ mã này với bất kỳ ai. GEME sẽ không yêu cầu bạn đọc mã xác nhận qua điện thoại.

Nếu bạn không yêu cầu tạo tài khoản GEME, bạn có thể bỏ qua email này.

Hẹn gặp bạn tại GEME,
Đội ngũ GEME

Cần hỗ trợ? ✉ {_options.SupportEmail}
© {year} GEME · More than just jewelry. It’s a story of you.
""";

        return SendInternalAsync(email, "Mã xác nhận tài khoản GEME", html, plainText);
    }

    public Task SendPasswordResetOtpAsync(string email, string customerName, string otp, TimeSpan lifetime)
    {
        var safeName = string.IsNullOrWhiteSpace(customerName)
            ? "bạn"
            : WebUtility.HtmlEncode(customerName.Trim());
        var safeOtp = WebUtility.HtmlEncode(otp);
        var safeSupportEmail = WebUtility.HtmlEncode(_options.SupportEmail);
        var durationMinutes = Math.Max(1, (int)Math.Ceiling(lifetime.TotalMinutes));
        var duration = $"{durationMinutes} phút";
        var year = DateTime.Now.Year;

        var html = $$"""
            <!doctype html>
            <html lang="vi">
              <head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>Đặt lại mật khẩu GEME</title></head>
              <body style="margin:0;padding:24px 12px;background:#FAFAF7;color:#103F35;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.6">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;margin:0 auto;border:1px solid #D9E2DD;background:#FAFAF7">
                  <tr><td style="padding:28px 32px 24px;border-bottom:1px solid #D9E2DD"><div style="font-family:Georgia,'Times New Roman',serif;font-size:28px;letter-spacing:5px;color:#103F35">✦ GEME</div><div style="margin-top:2px;font-size:11px;letter-spacing:1.2px;color:#63766F">Natural Gemstones · Fine Jewelry · For You</div></td></tr>
                  <tr><td style="padding:28px 32px 32px"><h1 style="margin:0 0 18px;font-family:Georgia,'Times New Roman',serif;font-size:28px;font-weight:normal;line-height:1.25;color:#103F35">Đặt lại mật khẩu</h1><p style="margin:0 0 12px">Chào {{safeName}},</p><p style="margin:0 0 20px">Nhập mã xác nhận dưới đây để đặt mật khẩu mới cho tài khoản GEME:</p><table role="presentation" cellspacing="0" cellpadding="0" border="0" style="width:100%;margin:0 0 18px;background:#EAF1EC;border:1px solid #D3E1D9"><tr><td align="center" style="padding:17px 12px;font-family:Arial,Helvetica,sans-serif;font-size:34px;font-weight:bold;letter-spacing:8px;line-height:1.3;color:#103F35;white-space:nowrap">{{safeOtp}}</td></tr></table><p style="margin:0 0 12px">Mã có hiệu lực trong {{duration}}, chỉ dùng một lần.</p><p style="margin:0 0 22px">Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này và không chia sẻ mã với bất kỳ ai.</p><p style="margin:0">Đội ngũ GEME</p></td></tr>
                  <tr><td style="padding:16px 32px;border-top:1px solid #D9E2DD;font-size:13px;color:#63766F">Cần hỗ trợ? Liên hệ {{safeSupportEmail}}<br>© {{year}} GEME. All rights reserved.</td></tr>
                </table>
              </body>
            </html>
            """;

        var greeting = string.IsNullOrWhiteSpace(customerName) ? "Chào bạn," : $"Chào {customerName.Trim()},";
        var plainText = $"""
            GEME
            Đặt lại mật khẩu

            {greeting}

            Nhập mã xác nhận sau để đặt mật khẩu mới: {otp}
            Mã có hiệu lực trong {duration}, chỉ dùng một lần.

            Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này và không chia sẻ mã với bất kỳ ai.

            Cần hỗ trợ? Liên hệ {_options.SupportEmail}
            © {year} GEME. All rights reserved.
            """;

        return SendInternalAsync(email, "Mã xác nhận đặt lại mật khẩu GEME", html, plainText);
    }

    public Task SendOrderConfirmationAsync(OrderConfirmationEmail order)
    {
        var safeName = string.IsNullOrWhiteSpace(order.CustomerName)
            ? "bạn"
            : WebUtility.HtmlEncode(order.CustomerName.Trim());
        var safeOrderCode = WebUtility.HtmlEncode(order.OrderCode);
        var statusLabel = OrderStatusLabel(order.Status);
        var safeStatus = WebUtility.HtmlEncode(statusLabel);
        var safePaymentMethod = WebUtility.HtmlEncode(PaymentMethodLabel(order.PaymentMethod));
        var safePaymentStatus = string.IsNullOrWhiteSpace(order.PaymentStatus)
            ? string.Empty
            : WebUtility.HtmlEncode(PaymentStatusLabel(order.PaymentStatus));
        var safePhone = WebUtility.HtmlEncode(string.IsNullOrWhiteSpace(order.CustomerPhone) ? "Chưa cung cấp" : order.CustomerPhone.Trim());
        var safeAddress = WebUtility.HtmlEncode(string.IsNullOrWhiteSpace(order.ShippingAddress) ? "Chưa cung cấp" : order.ShippingAddress.Trim());
        var safeNote = string.IsNullOrWhiteSpace(order.Note) ? string.Empty : WebUtility.HtmlEncode(order.Note.Trim());
        var supportEmail = WebUtility.HtmlEncode(_options.SupportEmail);
        var year = DateTimeOffset.Now.Year;
        var moneyCulture = CultureInfo.GetCultureInfo("vi-VN");
        string Money(decimal amount) => $"{amount.ToString("N0", moneyCulture)} ₫";

        var itemRows = new StringBuilder();
        var plainItems = new StringBuilder();
        foreach (var item in order.Items)
        {
            var variants = string.Join(" · ", new[] { item.Quality, item.BeadSize }.Where(value => !string.IsNullOrWhiteSpace(value)));
            var itemTitle = WebUtility.HtmlEncode(item.ProductName);
            var itemSku = WebUtility.HtmlEncode(string.IsNullOrWhiteSpace(item.ProductSku) ? "—" : item.ProductSku);
            var safeVariants = WebUtility.HtmlEncode(variants);
            itemRows.Append("<tr><td style=\"padding:13px 8px;border-top:1px solid #E5E9E4;color:#183F36;font-size:14px;line-height:1.45\"><strong style=\"font-weight:600\">")
                .Append(itemTitle)
                .Append("</strong><br><span style=\"font-size:12px;color:#718078\">SKU ").Append(itemSku).Append("</span>");
            if (!string.IsNullOrWhiteSpace(variants)) itemRows.Append("<br><span style=\"font-size:12px;color:#718078\">").Append(safeVariants).Append("</span>");
            itemRows.Append("</td><td align=\"center\" style=\"padding:13px 6px;border-top:1px solid #E5E9E4;color:#42574F;font-size:13px\">")
                .Append(item.Quantity.ToString(moneyCulture))
                .Append("</td><td align=\"right\" style=\"padding:13px 8px;border-top:1px solid #E5E9E4;color:#183F36;font-size:13px;white-space:nowrap\">")
                .Append(Money(item.LineTotal)).Append("</td></tr>");

            plainItems.Append("• ").Append(item.ProductName).Append(" (SKU ").Append(string.IsNullOrWhiteSpace(item.ProductSku) ? "—" : item.ProductSku).Append(")");
            if (!string.IsNullOrWhiteSpace(variants)) plainItems.Append(" · ").Append(variants);
            plainItems.Append(" — ").Append(item.Quantity).Append(" × ").Append(Money(item.UnitPrice)).Append(" = ").Append(Money(item.LineTotal)).AppendLine();
        }

        var itemHtml = itemRows.ToString();
        var noteBlock = string.IsNullOrEmpty(safeNote)
            ? string.Empty
            : $"<tr><td style=\"padding:0 28px 22px\"><div style=\"font-size:12px;color:#718078\">Ghi chú</div><div style=\"margin-top:4px;color:#183F36;font-size:14px\">{safeNote}</div></td></tr>";
        var paymentDetail = string.IsNullOrEmpty(safePaymentStatus) ? safePaymentMethod : $"{safePaymentMethod} · {safePaymentStatus}";

        var html = $$"""
            <!doctype html>
            <html lang="vi">
              <head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>GEME đã nhận đơn hàng {{safeOrderCode}}</title></head>
              <body style="margin:0;padding:24px 12px;background:#FAFAF7;color:#103F35;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6">
                <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">GEME đã tiếp nhận đơn hàng {{safeOrderCode}}. Thông tin sản phẩm và giao nhận ở bên dưới.</div>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;margin:0 auto;border:1px solid #D9E2DD;border-collapse:separate;background:#FAFAF7">
                  <tr><td style="padding:27px 28px 23px;border-bottom:1px solid #D9E2DD"><div style="font-family:Georgia,'Times New Roman',serif;font-size:27px;letter-spacing:5px;color:#103F35">✦ GEME</div><div style="margin-top:3px;font-size:11px;letter-spacing:1px;color:#63766F">Natural Gemstones · Fine Jewelry · For You</div></td></tr>
                  <tr><td style="padding:30px 28px 18px"><div style="margin-bottom:9px;font-size:10px;letter-spacing:1.5px;color:#718078">GEME · ĐƠN HÀNG CỦA BẠN</div><h1 style="margin:0 0 16px;font-family:Georgia,'Times New Roman',serif;font-size:29px;font-weight:normal;line-height:1.25;color:#103F35">GEME đã nhận đơn hàng</h1><p style="margin:0 0 12px">Chào {{safeName}},</p><p style="margin:0">Cảm ơn bạn đã chọn một thiết kế GEME. Đơn hàng đã được ghi nhận và đội ngũ GEME sẽ sớm kiểm tra thông tin trước khi chuẩn bị giao đến bạn.</p></td></tr>
                  <tr><td style="padding:10px 28px 22px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#EDF3EE;border:1px solid #D9E5DD"><tr><td style="padding:14px 16px"><div style="font-size:10px;letter-spacing:1px;color:#718078">MÃ ĐƠN HÀNG</div><div style="margin-top:2px;font-family:Georgia,'Times New Roman',serif;font-size:21px;letter-spacing:.4px;color:#103F35">{{safeOrderCode}}</div></td><td align="right" style="padding:14px 16px"><div style="font-size:10px;letter-spacing:1px;color:#718078">TRẠNG THÁI</div><div style="margin-top:4px;color:#103F35;font-size:13px;font-weight:bold">{{safeStatus}}</div></td></tr></table></td></tr>
                  <tr><td style="padding:0 28px 8px"><h2 style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:19px;font-weight:normal;color:#103F35">Sản phẩm trong đơn</h2></td></tr>
                  <tr><td style="padding:0 20px 20px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><thead><tr><th align="left" style="padding:8px;color:#718078;font-size:10px;font-weight:normal;letter-spacing:.7px">SẢN PHẨM</th><th align="center" style="padding:8px;color:#718078;font-size:10px;font-weight:normal;letter-spacing:.7px">SL</th><th align="right" style="padding:8px;color:#718078;font-size:10px;font-weight:normal;letter-spacing:.7px">THÀNH TIỀN</th></tr></thead><tbody>{{itemHtml}}</tbody></table></td></tr>
                  <tr><td style="padding:0 28px 22px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td style="padding:4px 0;color:#718078;font-size:13px">Tạm tính</td><td align="right" style="padding:4px 0;color:#42574F;font-size:13px">{{Money(order.Subtotal)}}</td></tr>{{(order.DiscountAmount > 0 ? $"<tr><td style=\"padding:4px 0;color:#718078;font-size:13px\">Ưu đãi</td><td align=\"right\" style=\"padding:4px 0;color:#42574F;font-size:13px\">−{Money(order.DiscountAmount)}</td></tr>" : string.Empty)}}<tr><td style="padding:4px 0;color:#718078;font-size:13px">Phí giao hàng</td><td align="right" style="padding:4px 0;color:#42574F;font-size:13px">{{Money(order.ShippingFee)}}</td></tr><tr><td style="padding:10px 0 0;border-top:1px solid #D9E2DD;color:#103F35;font-family:Georgia,'Times New Roman',serif;font-size:17px">Tổng thanh toán</td><td align="right" style="padding:10px 0 0;border-top:1px solid #D9E2DD;color:#103F35;font-size:16px;font-weight:bold">{{Money(order.TotalAmount)}}</td></tr></table></td></tr>
                  <tr><td style="padding:19px 28px;border-top:1px solid #D9E2DD"><h2 style="margin:0 0 13px;font-family:Georgia,'Times New Roman',serif;font-size:18px;font-weight:normal;color:#103F35">Thông tin giao nhận</h2><div style="font-size:12px;color:#718078">Người nhận</div><div style="margin-bottom:9px;color:#183F36;font-size:14px">{{WebUtility.HtmlEncode(order.CustomerName ?? "bạn")}}</div><div style="font-size:12px;color:#718078">Điện thoại</div><div style="margin-bottom:9px;color:#183F36;font-size:14px">{{safePhone}}</div><div style="font-size:12px;color:#718078">Địa chỉ</div><div style="margin-bottom:9px;color:#183F36;font-size:14px">{{safeAddress}}</div><div style="font-size:12px;color:#718078">Thanh toán</div><div style="color:#183F36;font-size:14px">{{WebUtility.HtmlEncode(paymentDetail)}}</div></td></tr>
                  {{noteBlock}}
                  <tr><td style="padding:19px 28px;border-top:1px solid #D9E2DD"><p style="margin:0 0 12px;color:#42574F">Nếu cần cập nhật thông tin đơn hàng, bạn có thể liên hệ GEME qua {{supportEmail}}.</p><p style="margin:0;font-family:Georgia,'Times New Roman',serif;font-style:italic;color:#49665C">More than just jewelry. It’s a story of you.</p></td></tr>
                  <tr><td style="padding:14px 28px;border-top:1px solid #D9E2DD;font-size:12px;color:#718078">© {{year}} GEME. All rights reserved.</td></tr>
                </table>
              </body>
            </html>
            """;

        var greeting = string.IsNullOrWhiteSpace(order.CustomerName) ? "Chào bạn," : $"Chào {order.CustomerName.Trim()},";
        var plainText = $"""
            GEME
            Natural Gemstones · Fine Jewelry · For You

            GEME đã nhận đơn hàng

            {greeting}

            Cảm ơn bạn đã chọn một thiết kế GEME. Đơn hàng đã được ghi nhận và đội ngũ GEME sẽ sớm kiểm tra thông tin trước khi chuẩn bị giao đến bạn.

            Mã đơn hàng: {order.OrderCode}
            Trạng thái: {statusLabel}

            SẢN PHẨM TRONG ĐƠN
            {plainItems}
            Tạm tính: {Money(order.Subtotal)}
            Ưu đãi: {Money(order.DiscountAmount)}
            Phí giao hàng: {Money(order.ShippingFee)}
            Tổng thanh toán: {Money(order.TotalAmount)}

            Người nhận: {order.CustomerName ?? "bạn"}
            Điện thoại: {order.CustomerPhone ?? "Chưa cung cấp"}
            Địa chỉ: {order.ShippingAddress ?? "Chưa cung cấp"}
            Thanh toán: {PaymentMethodLabel(order.PaymentMethod)}{(string.IsNullOrWhiteSpace(order.PaymentStatus) ? string.Empty : $" · {PaymentStatusLabel(order.PaymentStatus)}")}
            {(string.IsNullOrWhiteSpace(order.Note) ? string.Empty : $"Ghi chú: {order.Note}")}

            More than just jewelry. It’s a story of you.
            Cần hỗ trợ? Liên hệ {_options.SupportEmail}
            © {year} GEME. All rights reserved.
            """;

        return SendInternalAsync(order.Recipient, $"GEME · Đã tiếp nhận đơn hàng {order.OrderCode}", html, plainText);
    }

    public Task SendAsync(string to, string subject, string body)
    {
        var encodedBody = WebUtility.HtmlEncode(body);
        var html = $$"""
            <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#172033">
              <h2 style="color:#3157d5">Aegis Security</h2>
              <div style="font-size:17px;line-height:1.6">{{encodedBody}}</div>
              <p style="font-size:13px;color:#667085;margin-top:28px">Không chia sẻ mã này với bất kỳ ai.</p>
            </div>
            """;

        return SendInternalAsync(to, subject, html, body);
    }

    private async Task SendInternalAsync(string to, string subject, string html, string plainText)
    {
        EnsureConfigured();

        using var message = new MailMessage
        {
            From = new MailAddress(_options.FromEmail, _options.FromName),
            Subject = subject,
            Body = html,
            IsBodyHtml = true
        };
        message.To.Add(new MailAddress(to));
        message.AlternateViews.Add(
            AlternateView.CreateAlternateViewFromString(plainText, null, "text/plain"));

        using var client = new SmtpClient(_options.Host, _options.Port)
        {
            EnableSsl = _options.EnableSsl,
            UseDefaultCredentials = false,
            Credentials = new NetworkCredential(_options.Username, _options.Password),
            DeliveryMethod = SmtpDeliveryMethod.Network,
            Timeout = 15000
        };

        try
        {
            await client.SendMailAsync(message);
        }
        catch (SmtpException ex)
        {
            _logger.LogError(ex, "SMTP rejected email delivery.");
            throw new InvalidOperationException("Không thể gửi email lúc này. Vui lòng thử lại sau.", ex);
        }

        _logger.LogInformation("Email {Subject} sent.", subject);
    }

    private void EnsureConfigured()
    {
        if (string.IsNullOrWhiteSpace(_options.Host) ||
            string.IsNullOrWhiteSpace(_options.Username) ||
            string.IsNullOrWhiteSpace(_options.Password) ||
            string.IsNullOrWhiteSpace(_options.FromEmail))
        {
            throw new InvalidOperationException(
                "Email chưa được cấu hình. Hãy đặt Email:Username, Email:Password và Email:FromEmail.");
        }
    }

    private static string PaymentMethodLabel(string value) => value.ToUpperInvariant() switch
    {
        "COD" => "Thanh toán khi nhận hàng",
        "BANK_TRANSFER" => "Chuyển khoản",
        "MOMO" => "MoMo",
        "CREDIT_CARD" => "Thẻ ngân hàng",
        _ => value
    };

    private static string PaymentStatusLabel(string value) => value.ToUpperInvariant() switch
    {
        "PENDING" => "Chưa thanh toán",
        "PAID" => "Đã thanh toán",
        "FAILED" => "Thanh toán thất bại",
        "REFUNDED" => "Đã hoàn tiền",
        "PARTIALLY_REFUNDED" => "Đã hoàn một phần",
        _ => value
    };

    private static string OrderStatusLabel(string value) => value.ToUpperInvariant() switch
    {
        "PENDING_CONFIRMATION" => "Chờ GEME xác nhận",
        "PROCESSING" => "Đang chuẩn bị đơn hàng",
        "SHIPPING" => "Đang giao hàng",
        "DELIVERED" => "Đã giao hàng",
        "CANCELLED" => "Đã hủy",
        _ => value
    };
}
