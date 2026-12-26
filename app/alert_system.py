import os
import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart

def send_email_alert(device_id):
    sender_email = os.getenv('SENDER_EMAIL')
    receiver_email = os.getenv('RECEIVER_EMAIL')
    password = os.getenv('EMAIL_PASSWORD')
    smtp_server = os.getenv('SMTP_SERVER')
    smtp_port = os.getenv('SMTP_PORT')

    if not all([sender_email, receiver_email, password, smtp_server, smtp_port]):
        return False

    message = MIMEMultipart("alternative")
    message["Subject"] = f"Alert: Fault detected in {device_id}"
    message["From"] = sender_email
    message["To"] = receiver_email

    text = f"A fault has been detected in device {device_id}. Immediate attention is required."
    part = MIMEText(text, "plain")

    message.attach(part)

    try:
        with smtplib.SMTP_SSL(smtp_server, int(smtp_port), timeout=10) as server:
            server.login(sender_email, password)
            server.sendmail(sender_email, receiver_email, message.as_string())
        print(f"Alert sent for device {device_id}")
        return True
    except Exception as e:
        print(f"Failed to send alert for device {device_id}: {e}")
        return False

if __name__ == "__main__":
    send_email_alert("device_1")
