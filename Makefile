.PHONY: test test-unit test-integration test-frontend test-all test-dashboard test-dashboard-up test-dashboard-logs

test-unit:
	cd backend && python -m pytest app/ -v --tb=short -m "not integration and not netbox"

test-integration:
	cd backend && python -m pytest tests_integration/ -v --tb=short -m integration

test-frontend:
	cd frontend && npx vitest run --reporter=verbose

test-all: test-unit test-frontend test-integration

test: test-unit

test-dashboard:
	cd backend && python test_dashboard.py

test-dashboard-up:
	docker compose up -d --build leonardo-test-dashboard
	@echo "Test Dashboard: http://localhost:10099"

test-dashboard-logs:
	docker compose logs -f leonardo-test-dashboard
