package mail

import (
	"bytes"
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"html/template"
	"net"
	"net/smtp"
	"strings"
	"time"
)

// SMTPConfig holds the SMTP connection and sender settings for transactional emails.
type SMTPConfig struct {
	Host     string
	Port     string
	Username string
	Password string
	From     string
	Timeout  time.Duration
}

// SMTPMailer implements Mailer using an authenticated SMTP server (e.g., Gmail App Password).
type SMTPMailer struct {
	cfg      SMTPConfig
	sendMail func(ctx context.Context, addr string, a smtp.Auth, from string, to []string, msg []byte) error
}

// NewSMTPMailer validates SMTPConfig and returns a ready-to-use SMTPMailer.
func NewSMTPMailer(cfg SMTPConfig) (*SMTPMailer, error) {
	if strings.TrimSpace(cfg.Host) == "" {
		return nil, errors.New("SMTP_HOST is required")
	}
	if strings.TrimSpace(cfg.Port) == "" {
		cfg.Port = "587"
	}
	if strings.TrimSpace(cfg.Username) == "" {
		return nil, errors.New("SMTP_USERNAME is required")
	}
	if strings.TrimSpace(cfg.Password) == "" {
		return nil, errors.New("SMTP_PASSWORD is required")
	}
	if strings.TrimSpace(cfg.From) == "" {
		cfg.From = cfg.Username
	}
	if cfg.Timeout <= 0 {
		cfg.Timeout = 10 * time.Second
	}

	m := &SMTPMailer{cfg: cfg}
	m.sendMail = m.defaultSendMail
	return m, nil
}

type otpTemplateData struct {
	PurposeLabel string
	Heading      string
	Description  string
	Code         string
	ExpiryText   string
	SecurityNote string
	Year         int
}

var otpHTMLTemplate = template.Must(template.New("otp_email").Parse(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{{.Heading}}</title>
</head>
<body style="margin:0;padding:0;background-color:#090d10;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#e2e8f0;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#090d10;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#0e1215;border:1px solid #252d32;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:24px 28px;border-bottom:1px solid #1e2530;">
              <div style="font-size:20px;font-weight:700;letter-spacing:-0.02em;color:#ffffff;">
                Trade<span style="color:#00c995;">Drift</span>
              </div>
              <div style="margin-top:6px;display:inline-block;padding:4px 10px;border-radius:999px;background-color:rgba(0,201,149,0.12);border:1px solid rgba(0,201,149,0.35);color:#00c995;font-size:11px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;">
                {{.PurposeLabel}}
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 12px 0;font-size:20px;font-weight:600;color:#ffffff;">{{.Heading}}</h1>
              <p style="margin:0 0 22px 0;font-size:14px;line-height:1.6;color:#94a3b8;">{{.Description}}</p>
              <div style="margin:0 0 22px 0;padding:18px 20px;background-color:#090d10;border:1px solid #252d32;border-radius:12px;text-align:center;">
                <div style="font-size:11px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:#64748b;margin-bottom:8px;">
                  One-Time Verification Code
                </div>
                <div style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:34px;font-weight:700;letter-spacing:0.28em;color:#00c995;padding-left:0.28em;">
                  {{.Code}}
                </div>
              </div>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:rgba(148,163,184,0.06);border-radius:10px;padding:14px 16px;">
                <tr>
                  <td style="font-size:13px;line-height:1.55;color:#cbd5e1;">
                    <strong>Validity:</strong> {{.ExpiryText}}<br/>
                    <strong>Usage:</strong> This is a <strong>one-time OTP</strong> valid only for this single action.<br/>
                    <strong>Security:</strong> {{.SecurityNote}}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;border-top:1px solid #1e2530;font-size:12px;color:#64748b;text-align:center;">
              &copy; {{.Year}} TradeDrift &middot; Automated security message, please do not reply.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`))

func (m *SMTPMailer) SendVerificationCode(ctx context.Context, email string, code string) error {
	return m.sendOTPEmail(ctx, email, "Verify your TradeDrift account — Registration OTP", otpTemplateData{
		PurposeLabel: "Account Registration",
		Heading:      "Confirm your email address",
		Description:  "Use the one-time verification code below to complete your TradeDrift account registration and activate your wallet.",
		Code:         code,
		ExpiryText:   "Expires in 5 minutes.",
		SecurityNote: "Never share this code with anyone. If you did not create a TradeDrift account, you can safely ignore this email.",
		Year:         time.Now().UTC().Year(),
	})
}

func (m *SMTPMailer) SendPasswordResetCode(ctx context.Context, email string, code string) error {
	return m.sendOTPEmail(ctx, email, "Reset your TradeDrift password — Security OTP", otpTemplateData{
		PurposeLabel: "Password Reset",
		Heading:      "Reset your account password",
		Description:  "We received a request to reset the password for your TradeDrift account. Enter the one-time code below to set a new password.",
		Code:         code,
		ExpiryText:   "Expires in 5 minutes.",
		SecurityNote: "Never share this code with anyone. Completing this reset will sign out all active sessions. If you did not request a password reset, ignore this email.",
		Year:         time.Now().UTC().Year(),
	})
}

func (m *SMTPMailer) sendOTPEmail(ctx context.Context, toEmail, subject string, data otpTemplateData) error {
	if err := ctx.Err(); err != nil {
		return err
	}

	var htmlBuf bytes.Buffer
	if err := otpHTMLTemplate.Execute(&htmlBuf, data); err != nil {
		return fmt.Errorf("failed to render OTP email HTML: %w", err)
	}

	plainBody := fmt.Sprintf(
		"TradeDrift — %s\r\n\r\n%s\r\n\r\nYour One-Time OTP Code: %s\r\n\r\nValidity: %s\r\nUsage: This is a one-time OTP valid only for this single action.\r\nSecurity: %s\r\n",
		data.PurposeLabel, data.Description, data.Code, data.ExpiryText, data.SecurityNote,
	)

	boundary := fmt.Sprintf("tradedrift-otp-%d", time.Now().UnixNano())
	fromHeader := m.cfg.From
	if !strings.Contains(fromHeader, "<") {
		fromHeader = fmt.Sprintf("TradeDrift <%s>", m.cfg.From)
	}

	var msg bytes.Buffer
	msg.WriteString(fmt.Sprintf("From: %s\r\n", fromHeader))
	msg.WriteString(fmt.Sprintf("To: %s\r\n", toEmail))
	msg.WriteString(fmt.Sprintf("Subject: %s\r\n", subject))
	msg.WriteString("MIME-Version: 1.0\r\n")
	msg.WriteString(fmt.Sprintf("Content-Type: multipart/alternative; boundary=\"%s\"\r\n\r\n", boundary))

	msg.WriteString(fmt.Sprintf("--%s\r\n", boundary))
	msg.WriteString("Content-Type: text/plain; charset=\"UTF-8\"\r\n\r\n")
	msg.WriteString(plainBody)
	msg.WriteString("\r\n")

	msg.WriteString(fmt.Sprintf("--%s\r\n", boundary))
	msg.WriteString("Content-Type: text/html; charset=\"UTF-8\"\r\n\r\n")
	msg.Write(htmlBuf.Bytes())
	msg.WriteString("\r\n")

	msg.WriteString(fmt.Sprintf("--%s--\r\n", boundary))

	addr := net.JoinHostPort(m.cfg.Host, m.cfg.Port)
	auth := smtp.PlainAuth("", m.cfg.Username, m.cfg.Password, m.cfg.Host)
	return m.sendMail(ctx, addr, auth, m.cfg.From, []string{toEmail}, msg.Bytes())
}

func (m *SMTPMailer) defaultSendMail(ctx context.Context, addr string, auth smtp.Auth, from string, to []string, msg []byte) error {
	dialer := &net.Dialer{Timeout: m.cfg.Timeout}
	// Force IPv4 ("tcp4") so Docker containers without IPv6 routing never stall dialing smtp.gmail.com.
	conn, err := dialer.DialContext(ctx, "tcp4", addr)
	if err != nil {
		return fmt.Errorf("smtp dial %s failed: %w", addr, err)
	}
	_ = conn.SetDeadline(time.Now().Add(m.cfg.Timeout))

	client, err := smtp.NewClient(conn, m.cfg.Host)
	if err != nil {
		_ = conn.Close()
		return fmt.Errorf("smtp client init failed: %w", err)
	}
	defer func() { _ = client.Close() }()

	if ok, _ := client.Extension("STARTTLS"); ok {
		tlsCfg := &tls.Config{ServerName: m.cfg.Host, MinVersion: tls.VersionTLS12}
		if err := client.StartTLS(tlsCfg); err != nil {
			return fmt.Errorf("smtp starttls failed: %w", err)
		}
	}

	if err := client.Auth(auth); err != nil {
		return fmt.Errorf("smtp auth failed: %w", err)
	}
	if err := client.Mail(from); err != nil {
		return fmt.Errorf("smtp MAIL FROM failed: %w", err)
	}
	for _, rcpt := range to {
		if err := client.Rcpt(rcpt); err != nil {
			return fmt.Errorf("smtp RCPT TO %s failed: %w", rcpt, err)
		}
	}

	w, err := client.Data()
	if err != nil {
		return fmt.Errorf("smtp DATA failed: %w", err)
	}
	if _, err := w.Write(msg); err != nil {
		_ = w.Close()
		return fmt.Errorf("smtp write body failed: %w", err)
	}
	if err := w.Close(); err != nil {
		return fmt.Errorf("smtp close body failed: %w", err)
	}

	return client.Quit()
}
