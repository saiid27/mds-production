alter table public.print_jobs drop constraint print_jobs_strategy_check;
alter table public.print_jobs add constraint print_jobs_strategy_check check (strategy in ('browser','webusb','webserial','localbridge'));
