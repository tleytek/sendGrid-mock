const TemplateRenderer = require('../../../src/server/handler/TemplateRenderer');

const template = {
  id: 'd-verify',
  versions: [
    {
      active: 0,
      subject: 'Old subject',
      html_content: '<p>old</p>',
    },
    {
      active: 1,
      subject: 'Verify {{email}}',
      html_content: '<a href="{{{Action_Link}}}">Verify email</a> for {{email}}',
      plain_content: 'Verify: {{{Action_Link}}}',
    },
  ],
};

const templatedMail = {
  from: {email: 'no-reply@example.com'},
  template_id: 'd-verify',
  personalizations: [{
    to: [{email: 'student@example.com'}],
    dynamic_template_data: {
      Action_Link: 'https://app.example.com/join/confirm?t=abc&x=1',
      email: 'student@example.com',
    },
  }],
};

const templateHandlerAnswering = (answer) => ({
  getTemplate: jest.fn(() => Promise.resolve(answer)),
});

describe('TemplateRenderer', () => {

  test('adds the active version rendered with the dynamic template data', async () => {

    const templateHandler = templateHandlerAnswering({status: 200, body: template, source: 'upstream'});
    const sut = new TemplateRenderer(templateHandler);

    const mail = await sut.render(templatedMail);

    expect(templateHandler.getTemplate).toHaveBeenCalledWith('d-verify');
    expect(mail.subject).toBe('Verify student@example.com');
    expect(mail.content).toStrictEqual([
      {type: 'text/plain', value: 'Verify: https://app.example.com/join/confirm?t=abc&x=1'},
      {type: 'text/html', value: '<a href="https://app.example.com/join/confirm?t=abc&x=1">Verify email</a> for student@example.com'},
    ]);
    expect(mail.template_id).toBe('d-verify');
    expect(mail.personalizations).toStrictEqual(templatedMail.personalizations);
  });

  test('escapes double-stash values like SendGrid does', async () => {

    const templateHandler = templateHandlerAnswering({
      status: 200,
      body: {versions: [{active: 1, html_content: '<p>{{name}}</p>'}]},
      source: 'cache',
    });
    const sut = new TemplateRenderer(templateHandler);

    const mail = await sut.render({
      ...templatedMail,
      personalizations: [{to: [{email: 'a@example.com'}], dynamic_template_data: {name: '<b>Bo</b>'}}],
    });

    expect(mail.content).toStrictEqual([{type: 'text/html', value: '<p>&lt;b&gt;Bo&lt;/b&gt;</p>'}]);
  });

  test('keeps the sender subject when the mail has one', async () => {

    const sut = new TemplateRenderer(templateHandlerAnswering({status: 200, body: template, source: 'upstream'}));

    const mail = await sut.render({...templatedMail, subject: 'Sent subject'});

    expect(mail.subject).toBe('Sent subject');
  });

  test.each([
    ['the stub template (no template api key)', {status: 200, body: template, source: 'stub'}],
    ['an unknown template', {status: 404, body: {errors: []}, source: 'upstream'}],
    ['a template without an active version', {status: 200, body: {versions: [{active: 0}]}, source: 'upstream'}],
  ])('leaves the mail unchanged for %s', async (_case, answer) => {

    const sut = new TemplateRenderer(templateHandlerAnswering(answer));

    expect(await sut.render(templatedMail)).toBe(templatedMail);
  });

  test('leaves the mail unchanged when the template lookup throws', async () => {

    const sut = new TemplateRenderer({getTemplate: jest.fn(() => Promise.reject(new Error('boom')))});

    expect(await sut.render(templatedMail)).toBe(templatedMail);
  });

  test.each([
    ['mails without a template', {...templatedMail, template_id: undefined}],
    ['mails that carry their own content', {...templatedMail, content: [{type: 'text/plain', value: 'hi'}]}],
    ['mails with several personalizations', {...templatedMail, personalizations: [templatedMail.personalizations[0], templatedMail.personalizations[0]]}],
  ])('does not look up templates for %s', async (_case, mail) => {

    const templateHandler = templateHandlerAnswering({status: 200, body: template, source: 'upstream'});
    const sut = new TemplateRenderer(templateHandler);

    expect(await sut.render(mail)).toBe(mail);
    expect(templateHandler.getTemplate).not.toHaveBeenCalled();
  });
});
