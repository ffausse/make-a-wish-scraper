- name: Diagnose DonorDrive API
  run: |
    echo "Testing event endpoint..."
    curl -sS -o /dev/null -w "Event HTTP: %{http_code}\n" \
      "https://makeawishca.donordrive.com/api/1.3/events/1628"

    echo "Testing participants endpoint..."
    curl -sS -o /dev/null -w "Participants HTTP: %{http_code}\n" \
      "https://makeawishca.donordrive.com/api/1.3/events/1628/participants?limit=10"

    echo "Testing participants with pagination..."
    curl -sS -o /dev/null -w "Pagination HTTP: %{http_code}\n" \
      "https://makeawishca.donordrive.com/api/1.3/events/1628/participants?limit=100&offset=0"
