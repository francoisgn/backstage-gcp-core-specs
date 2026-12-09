import { createRefusedEmailLog, REFUSED_EMAIL_MESSAGE } from './refusedEmails';

describe('createRefusedEmailLog', () => {
  it('logs each address once (case and surrounding blanks ignored), with its source, through logField', () => {
    const logger = { warn: jest.fn() };
    const log = createRefusedEmailLog('directory', logger);
    log(' John-@example.com ');
    log('john-@EXAMPLE.com');
    log('a‮b-@example.com');
    expect(logger.warn.mock.calls).toEqual([
      [REFUSED_EMAIL_MESSAGE, { source: 'directory', email: 'John-@example.com' }],
      [REFUSED_EMAIL_MESSAGE, { source: 'directory', email: 'a b-@example.com' }],
    ]);
  });

  it('ignores blanks and non-strings, and does nothing without a logger', () => {
    const logger = { warn: jest.fn() };
    const log = createRefusedEmailLog('identity', logger);
    log('');
    log('   ');
    log(undefined);
    log(42);
    expect(logger.warn).not.toHaveBeenCalled();
    expect(() => createRefusedEmailLog('identity')('x-@example.com')).not.toThrow();
  });

  it('remembers at most 1000 addresses: the oldest is forgotten and logged again', () => {
    const logger = { warn: jest.fn() };
    const log = createRefusedEmailLog('notifications', logger);
    for (let i = 0; i < 1001; i++) log(`u${i}-@example.com`);
    expect(logger.warn).toHaveBeenCalledTimes(1001);
    log('u1000-@example.com');
    log('u1-@example.com');
    expect(logger.warn).toHaveBeenCalledTimes(1001);
    log('u0-@example.com');
    expect(logger.warn).toHaveBeenCalledTimes(1002);
  });
});
