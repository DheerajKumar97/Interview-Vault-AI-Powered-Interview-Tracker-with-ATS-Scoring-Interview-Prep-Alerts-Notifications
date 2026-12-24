"""
Email Service - Send emails via Gmail SMTP (primary) with automatic Brevo API fallback
"""
import asyncio
import html
import os
import smtplib
import ssl
import time
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid
from typing import Optional

import httpx
from config import settings

SUPPORT_INBOX_EMAIL = "interviewvault.2026@gmail.com"

SMTP_HOST = "smtp.gmail.com"
SMTP_PORT = 465
SMTP_TIMEOUT_SECONDS = 8.0
SMTP_CIRCUIT_BREAKER_SECONDS = 600

# Skip repeated SMTP timeout waits when outbound SMTP ports are blocked (e.g., Render free tier).
_smtp_unreachable_until: float = 0.0


def _reset_smtp_circuit_breaker() -> None:
    """Reset the SMTP unreachable circuit breaker (used by unit tests)."""
    global _smtp_unreachable_until
    _smtp_unreachable_until = 0.0


def _get_smtp_credentials() -> tuple[str, str]:
    """Read Gmail SMTP credentials from env/settings, stripping spaces from App Passwords."""
    smtp_user = (
        os.getenv("SMTP_USER") if os.getenv("SMTP_USER") is not None else settings.SMTP_USER
    ) or ""
    raw_pass = (
        os.getenv("SMTP_PASS") if os.getenv("SMTP_PASS") is not None else settings.SMTP_PASS
    ) or ""
    return smtp_user.strip(), "".join(raw_pass.split())


def _normalize_email_list(emails: Optional[list[str]]) -> list[str]:
    """Strip, validate basic format, and deduplicate optional CC/BCC email lists."""
    if not emails:
        return []
    seen: set[str] = set()
    cleaned: list[str] = []
    for raw in emails:
        addr = str(raw or "").strip()
        if not addr or "@" not in addr:
            continue
        key = addr.lower()
        if key not in seen:
            seen.add(key)
            cleaned.append(addr)
    return cleaned


def _send_gmail_smtp_sync(
    smtp_user: str,
    smtp_pass: str,
    to_email: str,
    to_name: str,
    subject: str,
    html_content: str,
    sender_name: str,
    reply_to_email: Optional[str] = None,
    reply_to_name: Optional[str] = None,
    cc_emails: Optional[list[str]] = None,
    bcc_emails: Optional[list[str]] = None,
) -> str:
    """Send an HTML email synchronously over Gmail SMTP SSL (port 465)."""
    message_id = make_msgid(domain="gmail.com")
    cc_list = _normalize_email_list(cc_emails)
    bcc_list = _normalize_email_list(bcc_emails)
    msg = EmailMessage()
    msg["From"] = formataddr((sender_name, smtp_user))
    msg["To"] = formataddr((to_name, to_email)) if to_name else to_email
    if cc_list:
        msg["Cc"] = ", ".join(cc_list)
    if bcc_list:
        msg["Bcc"] = ", ".join(bcc_list)
    if reply_to_email:
        msg["Reply-To"] = formataddr((reply_to_name or reply_to_email, reply_to_email))
    msg["Subject"] = subject
    msg["Date"] = formatdate(localtime=True)
    msg["Message-ID"] = message_id
    msg.set_content("Please view this email in an HTML-compatible email client.")
    msg.add_alternative(html_content, subtype="html")

    context = ssl.create_default_context()
    with smtplib.SMTP_SSL(SMTP_HOST, SMTP_PORT, timeout=SMTP_TIMEOUT_SECONDS, context=context) as server:
        server.login(smtp_user, smtp_pass)
        server.send_message(msg)

    return message_id


async def _send_via_brevo_api(
    to_email: str,
    to_name: str,
    subject: str,
    html_content: str,
    sender_name: str,
    sender_email: str,
    brevo_api_key: str,
    reply_to_email: Optional[str] = None,
    reply_to_name: Optional[str] = None,
    cc_emails: Optional[list[str]] = None,
    bcc_emails: Optional[list[str]] = None,
) -> dict:
    """Send email via Brevo HTTP API as a fallback transport."""
    effective_reply_email = (reply_to_email or sender_email).strip()
    effective_reply_name = (reply_to_name or sender_name).strip()
    cc_list = _normalize_email_list(cc_emails)
    bcc_list = _normalize_email_list(bcc_emails)
    email_data = {
        "sender": {
            "name": sender_name,
            "email": sender_email,
        },
        "to": [
            {
                "email": to_email,
                "name": to_name,
            }
        ],
        "replyTo": {
            "name": effective_reply_name,
            "email": effective_reply_email,
        },
        "subject": subject,
        "htmlContent": html_content,
    }
    if cc_list:
        email_data["cc"] = [{"email": addr} for addr in cc_list]
    if bcc_list:
        email_data["bcc"] = [{"email": addr} for addr in bcc_list]

    async with httpx.AsyncClient() as client:
        response = await client.post(
            "https://api.brevo.com/v3/smtp/email",
            json=email_data,
            headers={
                "accept": "application/json",
                "api-key": brevo_api_key,
                "content-type": "application/json",
            },
            timeout=15.0,
        )

        response.raise_for_status()
        data = response.json()

        return {
            "success": True,
            "messageId": data.get("messageId"),
            "provider": "brevo",
            "message": "Email sent successfully",
        }


async def send_email_via_brevo(
    to_email: str,
    to_name: str,
    subject: str,
    html_content: str,
    sender_name: str = "Interview Vault",
    sender_email: str = None,
    reply_to_email: Optional[str] = None,
    reply_to_name: Optional[str] = None,
    cc_emails: Optional[list[str]] = None,
    bcc_emails: Optional[list[str]] = None,
) -> dict:
    """
    Send email using Gmail SMTP (primary, full DMARC/DKIM alignment for @gmail.com)
    with automatic fallback to Brevo HTTP API if SMTP is unavailable or blocked.

    Preserves the historical function name and return shape for all existing callers.
    """
    global _smtp_unreachable_until

    smtp_user, smtp_pass = _get_smtp_credentials()
    brevo_api_key = (
        os.getenv("BREVO_API_KEY") if os.getenv("BREVO_API_KEY") is not None else settings.BREVO_API_KEY
    ) or ""
    brevo_api_key = brevo_api_key.strip()
    effective_sender = (sender_email or smtp_user or "noreply@interviewvault.ai").strip()

    # Attempt 1: Gmail SMTP (native DKIM/SPF/DMARC pass for @gmail.com)
    if smtp_user and smtp_pass and time.monotonic() >= _smtp_unreachable_until:
        try:
            message_id = await asyncio.to_thread(
                _send_gmail_smtp_sync,
                smtp_user,
                smtp_pass,
                to_email,
                to_name,
                subject,
                html_content,
                sender_name,
                reply_to_email,
                reply_to_name,
                cc_emails,
                bcc_emails,
            )
            return {
                "success": True,
                "messageId": message_id,
                "provider": "gmail_smtp",
                "message": "Email sent successfully",
            }
        except Exception as smtp_exc:
            if isinstance(smtp_exc, (TimeoutError, ConnectionError, OSError)) and not isinstance(
                smtp_exc, smtplib.SMTPException
            ):
                _smtp_unreachable_until = time.monotonic() + SMTP_CIRCUIT_BREAKER_SECONDS
            print(
                f"[Email] Gmail SMTP failed ({type(smtp_exc).__name__}); falling back to Brevo API.",
                flush=True,
            )
            if not brevo_api_key:
                raise RuntimeError(
                    f"Gmail SMTP failed ({type(smtp_exc).__name__}) and BREVO_API_KEY is not configured."
                ) from smtp_exc

    # Attempt 2: Brevo HTTP API fallback
    if not brevo_api_key:
        raise ValueError(
            "Neither Gmail SMTP (SMTP_USER/SMTP_PASS) nor BREVO_API_KEY is configured for sending emails"
        )

    return await _send_via_brevo_api(
        to_email=to_email,
        to_name=to_name,
        subject=subject,
        html_content=html_content,
        sender_name=sender_name,
        sender_email=effective_sender,
        brevo_api_key=brevo_api_key,
        reply_to_email=reply_to_email,
        reply_to_name=reply_to_name,
        cc_emails=cc_emails,
        bcc_emails=bcc_emails,
    )


send_email = send_email_via_brevo


def get_signin_email_html(
    full_name: str,
    email: str,
    login_time: str,
    browser_info: str,
    ip_address: str
) -> str:
    """Generate HTML for sign-in notification email"""
    frontend_url = settings.FRONTEND_URL
    
    return f'''
    <!DOCTYPE html>
    <html>
    <head>
        <style>
            body {{ font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f5f5f5; margin: 0; padding: 0; }}
            .container {{ max-width: 600px; margin: 20px auto; background: white; border-radius: 12px; box-shadow: 0 4px 20px rgba(0,0,0,0.1); overflow: hidden; }}
            .header {{ background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 40px 20px; text-align: center; }}
            .logo {{ width: 240px; height: auto; margin-bottom: 20px; }}
            .content {{ padding: 40px 30px; }}
            .alert-box {{ background-color: #fff8e1; border-left: 4px solid #ffc107; padding: 20px; margin: 25px 0; border-radius: 4px; }}
            .info-table {{ width: 100%; border-collapse: collapse; margin-top: 20px; }}
            .info-table td {{ padding: 12px 0; border-bottom: 1px solid #eee; color: #333; }}
            .info-label {{ font-weight: 600; color: #666; width: 100px; }}
            .footer {{ background-color: #f8f9fa; padding: 25px; text-align: center; font-size: 13px; color: #888; border-top: 1px solid #eee; }}
            .btn {{ display: inline-block; background: #667eea; color: white; padding: 14px 28px; border-radius: 8px; text-decoration: none; margin: 25px 0; font-weight: 600; box-shadow: 0 4px 6px rgba(102, 126, 234, 0.25); }}
            h1 {{ margin: 0; font-size: 24px; font-weight: 700; }}
            p {{ line-height: 1.6; color: #444; }}
        </style>
    </head>
    <body>
        <div class="container">
            <div class="header">
                <img src="https://raw.githubusercontent.com/DheerajKumar97/Interview-Vault-BI-Powered-Interview-Tracker-with-ATS-Score-Calculation-Alerts-and-Nofitication/main/public/logo.png" alt="Interview Vault" class="logo">
                <h1>New Login Detected</h1>
            </div>
            <div class="content">
                <p>Hello {full_name or 'User'},</p>
                <p>We detected a new login to your Interview Vault account.</p>
                
                <div class="alert-box">
                    <strong>⚠️ Security Alert:</strong> If this wasn't you, please change your password immediately.
                </div>
                
                <h3>Login Details</h3>
                <table class="info-table">
                    <tr>
                        <td class="info-label">Email:</td>
                        <td>{email}</td>
                    </tr>
                    <tr>
                        <td class="info-label">Time:</td>
                        <td>{login_time or 'Unknown'}</td>
                    </tr>
                    <tr>
                        <td class="info-label">Browser:</td>
                        <td>{browser_info or 'Unknown'}</td>
                    </tr>
                    <tr>
                        <td class="info-label">IP Address:</td>
                        <td>{ip_address or 'Not Available'}</td>
                    </tr>
                </table>
                
                <p style="margin-top: 35px; text-align: center;">
                    <a href="{frontend_url}/auth/forgot-password" class="btn">Reset Password</a>
                </p>
                
                <p style="margin-top: 30px; font-size: 14px; color: #666;">Questions? Contact us at <a href="mailto:interviewvault.2026@gmail.com" style="color: #667eea; text-decoration: none;">interviewvault.2026@gmail.com</a></p>
            </div>
            <div class="footer">
                <p>&copy; 2025 Interview Vault. All rights reserved.</p>
                <p>Made by <strong>Dheeraj Kumar K</strong> for Job Seekers</p>
            </div>
        </div>
    </body>
    </html>
    '''


def get_signup_email_html(full_name: str, email: str) -> str:
    """Generate HTML for sign-up welcome email"""
    app_url = settings.VITE_APP_URL
    
    return f'''
    <!DOCTYPE html>
    <html>
    <head>
        <style>
            body {{ font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f5f5f5; margin: 0; padding: 0; }}
            .container {{ max-width: 600px; margin: 20px auto; background: white; border-radius: 16px; box-shadow: 0 4px 20px rgba(0,0,0,0.1); overflow: hidden; }}
            .header {{ background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 50px 20px; text-align: center; position: relative; }}
            .logo {{ width: 300px; height: auto; margin-bottom: 25px; }}
            .content {{ padding: 40px 30px; }}
            .welcome-text {{ font-size: 18px; color: #333; line-height: 1.6; text-align: center; margin-bottom: 30px; }}
            .features-grid {{ display: grid; grid-template-columns: 1fr 1fr; gap: 15px; margin: 30px 0; }}
            .feature-card {{ background: #f8f9fa; padding: 15px; border-radius: 10px; text-align: center; border: 1px solid #eee; }}
            .feature-icon {{ font-size: 24px; margin-bottom: 10px; display: block; }}
            .feature-title {{ font-weight: 700; color: #444; display: block; margin-bottom: 5px; font-size: 14px; }}
            .feature-desc {{ font-size: 12px; color: #666; }}
            .btn {{ display: block; width: 200px; margin: 30px auto; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 16px 0; border-radius: 50px; text-decoration: none; font-weight: 700; text-align: center; box-shadow: 0 4px 15px rgba(118, 75, 162, 0.4); }}
            .footer {{ background-color: #f8f9fa; padding: 30px; text-align: center; font-size: 13px; color: #888; border-top: 1px solid #eee; }}
            h1 {{ margin: 0; font-size: 28px; font-weight: 800; letter-spacing: -0.5px; }}
        </style>
    </head>
    <body>
        <div class="container">
            <div class="header">
                <img src="https://raw.githubusercontent.com/DheerajKumar97/Interview-Vault-BI-Powered-Interview-Tracker-with-ATS-Score-Calculation-Alerts-and-Nofitication/main/public/logo.png" alt="Interview Vault" class="logo">
                <h1>Welcome Aboard! 🚀</h1>
                <p style="margin-top: 10px; opacity: 0.9;">Your dream job is just around the corner</p>
            </div>
            <div class="content">
                <p class="welcome-text">Hi {full_name or 'Future Achiever'},<br>Thank you for joining <strong>Interview Vault</strong>. We've built the ultimate tool to help you organize, track, and ace your job search.</p>
                
                <div style="text-align: center; margin: 40px 0;">
                    <a href="{app_url}" class="btn">Start Tracking Now</a>
                </div>

                <h3 style="text-align: center; color: #555;">Everything you need to succeed:</h3>
                
                <div class="features-grid">
                    <div class="feature-card">
                        <span class="feature-icon"></span>
                        <span class="feature-title">Track Applications</span>
                        <span class="feature-desc">All your applications in one organized dashboard</span>
                    </div>
                    <div class="feature-card">
                        <span class="feature-icon"></span>
                        <span class="feature-title">Schedule Interviews</span>
                        <span class="feature-desc">Never miss a meeting with built-in calendar</span>
                    </div>
                    <div class="feature-card">
                        <span class="feature-icon">📈</span>
                        <span class="feature-title">View Analytics</span>
                        <span class="feature-desc">Visualize your progress and success rate</span>
                    </div>
                    <div class="feature-card">
                        <span class="feature-icon">📝</span>
                        <span class="feature-title">Manage Notes</span>
                        <span class="feature-desc">Keep track of important details and feedback</span>
                    </div>
                </div>
                
                <p style="text-align: center; margin-top: 40px; color: #666;">
                    Need help getting started? <br>
                    Contact us at <a href="mailto:interviewvault.2026@gmail.com" style="color: #667eea; text-decoration: none; font-weight: 600;">interviewvault.2026@gmail.com</a>
                </p>
            </div>
            <div class="footer">
                <p>&copy; 2025 Interview Vault. All rights reserved.</p>
                <p>Made by <strong>Dheeraj Kumar K</strong> for Job Seekers</p>
            </div>
        </div>
    </body>
    </html>
    '''


def get_otp_email_html(otp: str) -> str:
    """Generate HTML for OTP email"""
    return f'''
    <!DOCTYPE html>
    <html>
    <head>
        <style>
            body {{ font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f5f5f5; margin: 0; padding: 0; }}
            .container {{ max-width: 500px; margin: 20px auto; background: white; border-radius: 12px; box-shadow: 0 4px 20px rgba(0,0,0,0.1); overflow: hidden; }}
            .header {{ background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 30px 20px; text-align: center; }}
            .content {{ padding: 40px 30px; text-align: center; }}
            .otp-code {{ font-size: 36px; font-weight: 800; letter-spacing: 5px; color: #667eea; background: #f8f9fa; padding: 20px; border-radius: 8px; border: 2px dashed #667eea; margin: 20px 0; display: inline-block; }}
            .footer {{ background-color: #f8f9fa; padding: 20px; text-align: center; font-size: 12px; color: #888; }}
        </style>
    </head>
    <body>
        <div class="container">
            <div class="header">
                <h1>Password Reset</h1>
            </div>
            <div class="content">
                <p>Hello,</p>
                <p>You requested to reset your password. Use the code below to proceed:</p>
                
                <div class="otp-code">{otp}</div>
                
                <p style="color: #666; font-size: 14px;">This code will expire in 10 minutes.</p>
                <p style="color: #666; font-size: 14px;">If you didn't request this, please ignore this email.</p>
            </div>
            <div class="footer">
                <p>&copy; 2025 Interview Vault Security</p>
            </div>
        </div>
    </body>
    </html>
    '''


def get_support_query_email_html(
    user_name: str,
    user_email: str,
    query: str,
    description: str,
    sent_time: str,
) -> str:
    """Generate HTML for a Help & Support user query email sent to the support inbox."""
    safe_name = html.escape(user_name or "User")
    safe_email = html.escape(user_email or "Not provided")
    safe_query = html.escape(query or "")
    safe_description = html.escape(description or "").replace("\n", "<br>")
    safe_time = html.escape(sent_time or "")

    return f'''
    <!DOCTYPE html>
    <html>
    <head>
        <style>
            body {{ font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f4f6fb; margin: 0; padding: 0; }}
            .container {{ max-width: 620px; margin: 24px auto; background: #ffffff; border-radius: 12px; box-shadow: 0 4px 20px rgba(23,37,84,0.08); overflow: hidden; border: 1px solid #e2e8f0; }}
            .header {{ background: linear-gradient(135deg, #2563eb 0%, #9333ea 100%); color: #ffffff; padding: 28px 24px; text-align: left; }}
            .header h1 {{ margin: 0; font-size: 20px; font-weight: 700; }}
            .header p {{ margin: 6px 0 0; font-size: 13px; color: rgba(255,255,255,0.88); }}
            .content {{ padding: 24px; color: #1e293b; }}
            .details-table {{ width: 100%; border-collapse: collapse; margin-bottom: 20px; }}
            .details-table td {{ padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 14px; vertical-align: top; }}
            .details-label {{ font-weight: 600; color: #475569; width: 150px; background-color: #f8fafc; }}
            .desc-label {{ font-size: 13px; font-weight: 700; color: #334155; margin: 0 0 8px; text-transform: uppercase; letter-spacing: 0.03em; }}
            .desc-box {{ background-color: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #2563eb; border-radius: 8px; padding: 14px 16px; font-size: 14px; line-height: 1.6; color: #0f172a; white-space: pre-wrap; }}
            .footer {{ background-color: #f8fafc; padding: 16px 24px; text-align: center; font-size: 12px; color: #64748b; border-top: 1px solid #e2e8f0; }}
        </style>
    </head>
    <body>
        <div class="container">
            <div class="header">
                <h1>New Help &amp; Support Query</h1>
                <p>Submitted via Interview Vault Help &amp; Support</p>
            </div>
            <div class="content">
                <table class="details-table">
                    <tr>
                        <td class="details-label">User Name</td>
                        <td><strong>{safe_name}</strong> ({safe_email})</td>
                    </tr>
                    <tr>
                        <td class="details-label">Query</td>
                        <td>{safe_query}</td>
                    </tr>
                    <tr>
                        <td class="details-label">Query Sent Time</td>
                        <td>{safe_time}</td>
                    </tr>
                </table>
                <p class="desc-label">Description</p>
                <div class="desc-box">{safe_description}</div>
            </div>
            <div class="footer">
                <p>Reply directly to this email to respond to {safe_name} ({safe_email}).</p>
            </div>
        </div>
    </body>
    </html>
    '''
