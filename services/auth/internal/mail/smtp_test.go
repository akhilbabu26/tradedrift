package mail

import (
	"context"
	"net/smtp"
	"strings"
	"testing"
)

func TestSMTPMailer_RendersPurposeAndOTP(t *testing.T) {
	m, err := NewSMTPMailer(SMTPConfig{
		Host:     "smtp.gmail.com",
		Port:     "587",
		Username: "sender@gmail.com",
		Password: "app-password",
	})
	if err != nil {
		t.Fatalf("unexpected error creating mailer: %v", err)
	}

	var capturedFrom string
	var capturedTo []string
	var capturedMsg string

	m.sendMail = func(ctx context.Context, addr string, a smtp.Auth, from string, to []string, msg []byte) error {
		capturedFrom = from
		capturedTo = to
		capturedMsg = string(msg)
		return nil
	}

	if err := m.SendVerificationCode(context.Background(), "user@example.com", "482913"); err != nil {
		t.Fatalf("SendVerificationCode failed: %v", err)
	}

	if capturedFrom != "sender@gmail.com" {
		t.Fatalf("expected from sender@gmail.com, got %s", capturedFrom)
	}
	if len(capturedTo) != 1 || capturedTo[0] != "user@example.com" {
		t.Fatalf("unexpected recipients: %v", capturedTo)
	}
	for _, expected := range []string{
		"Account Registration",
		"482913",
		"Expires in 5 minutes.",
		"one-time OTP",
		"Content-Type: text/html",
		"Content-Type: text/plain",
	} {
		if !strings.Contains(capturedMsg, expected) {
			t.Errorf("expected email payload to contain %q", expected)
		}
	}

	if err := m.SendPasswordResetCode(context.Background(), "user@example.com", "910274"); err != nil {
		t.Fatalf("SendPasswordResetCode failed: %v", err)
	}
	for _, expected := range []string{"Password Reset", "910274", "Expires in 5 minutes."} {
		if !strings.Contains(capturedMsg, expected) {
			t.Errorf("expected reset email payload to contain %q", expected)
		}
	}
}
