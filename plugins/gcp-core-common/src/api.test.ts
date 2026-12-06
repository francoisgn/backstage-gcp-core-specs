import { myProjectsQuerySchema, myProjectsResponseSchema } from './api';

describe('REST contracts', () => {
  it('parses the my-projects query with a default minimum level', () => {
    expect(myProjectsQuerySchema.parse({})).toEqual({ minLevel: 'read' });
    expect(myProjectsQuerySchema.parse({ minLevel: 'configure' })).toEqual({ minLevel: 'configure' });
    expect(() => myProjectsQuerySchema.parse({ minLevel: 'owner' })).toThrow();
  });

  it('validates a my-projects response', () => {
    const body = {
      items: [
        {
          projectId: 'demo-project-1',
          displayName: 'Demo 1',
          labels: {},
          accessLevel: 'read',
          accessSource: 'simulated',
        },
      ],
    };
    expect(myProjectsResponseSchema.parse(body)).toEqual(body);
  });
});
