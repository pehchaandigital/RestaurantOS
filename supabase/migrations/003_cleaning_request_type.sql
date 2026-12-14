-- Allow automated waiter notifications for post-payment table cleaning
DO $$
DECLARE
  c_name text;
BEGIN
  SELECT conname INTO c_name
  FROM pg_constraint
  WHERE conrelid = 'service_requests'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%request_type%';

  IF c_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE service_requests DROP CONSTRAINT %I', c_name);
  END IF;
END $$;

ALTER TABLE service_requests
  ADD CONSTRAINT service_requests_request_type_check
  CHECK (request_type IN ('WAITER', 'WATER', 'BILL', 'CLEANING', 'OTHER'));
