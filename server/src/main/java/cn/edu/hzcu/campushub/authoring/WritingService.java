package cn.edu.hzcu.campushub.authoring;

import static cn.edu.hzcu.campushub.authoring.WritingModels.*;
import cn.edu.hzcu.campushub.article.ArticleModels.Category;
import cn.edu.hzcu.campushub.auth.AuthService;
import cn.edu.hzcu.campushub.common.ApiException;
import cn.edu.hzcu.campushub.common.RequestTrace;
import static cn.edu.hzcu.campushub.common.RequestTrace.stage;
import static cn.edu.hzcu.campushub.common.RequestTrace.Stage.*;

import cn.edu.hzcu.campushub.audit.BusinessAudit;
import cn.edu.hzcu.campushub.audit.BusinessAudit.*;
import java.time.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.*;
import org.springframework.transaction.support.*;
import org.springframework.web.multipart.MultipartFile;

@Service
public class WritingService {
    private final WritingRepository repository;
    private final MarkdownReferences markdown;
    private final MediaStore files;
    private final AuthService auth;
    private final Clock clock;
    private final BusinessAudit audit;
    private final TransactionTemplate write,read;
    private final boolean allowDemoContent;
    public WritingService(WritingRepository repository,MarkdownReferences markdown,MediaStore files,AuthService auth,Clock clock,PlatformTransactionManager manager,BusinessAudit audit,
                          @Value("${campushub.authoring.allow-demo-content:true}") boolean allowDemoContent){
        this.repository=repository;this.markdown=markdown;this.files=files;this.auth=auth;this.clock=clock;this.audit=audit;
        this.allowDemoContent=allowDemoContent;
        write=new TransactionTemplate(manager);write.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
        read=new TransactionTemplate(manager);read.setReadOnly(true);read.setIsolationLevel(TransactionDefinition.ISOLATION_REPEATABLE_READ);
    }
    public static ApiException conflict(String code){return new ApiException(HttpStatus.CONFLICT,code,"修订号或内容状态已变化，请重新读取后确认操作");}
    private static void revision(Article a,long expected){cn.edu.hzcu.campushub.common.RequestTrace.article(a.id());cn.edu.hzcu.campushub.common.RequestTrace.revisions(expected,a.revision());if(a.revision()!=expected)throw conflict("REVISION_CONFLICT");}
    private static void editable(Article a){if(Set.of("ADMIN_HIDDEN","DELETED").contains(a.state()))throw conflict("STATE_CONFLICT");}
    private void categories(Content c){repository.categories(c.tags().jobIds(),"JOB");repository.categories(c.tags().majorIds(),"MAJOR");repository.categories(c.tags().companyIds(),"COMPANY");repository.categories(c.tags().topicIds(),"TOPIC");}
    public Category tag(long user,String kind,String name){return RequestTrace.write(write,tx->{
        stage(TARGET);
        repository.lockUser(user);
        // Tags are immediately visible in the shared catalog.
        repository.assertUnrestricted(user, "PUBLISH");
        stage(PERSIST);
        return repository.tag(kind, name);
    });}
    public Profile profile(long user){return read.execute(tx->{stage(READ);return repository.profile(user);});}
    public Profile updateProfile(long user,Profile incoming){return RequestTrace.write(write,tx->{
        stage(TARGET);repository.lockUser(user);Profile previous=repository.profile(user);cn.edu.hzcu.campushub.common.RequestTrace.revisions(incoming.revision(),previous.revision());if(previous.revision()!=incoming.revision())throw conflict("REVISION_CONFLICT");
        if(incoming.majorId()!=null)repository.categories(List.of(incoming.majorId()),"MAJOR");
        stage(PERSIST);Profile saved=new Profile(previous.revision()+1,incoming.nickname(),incoming.majorId(),incoming.currentStage(),incoming.bio());repository.profile(user,saved);
        audit.changed(user,Action.PROFILE_UPDATE,ObjectType.PROFILE,user,previous.revision(),saved.revision(),null,null);return saved;
    });}
    public Created create(long user,String request){return RequestTrace.write(write,tx->{stage(TARGET);repository.lockUser(user);stage(RECEIPT);Long previous=repository.created(user,request);if(previous!=null){RequestTrace.article(previous);return new Created(previous);}stage(PERSIST);long id=repository.allocate("article");repository.create(id,user,request,clock.instant());RequestTrace.article(id);return new Created(id);});}
    public OwnedPage list(long user, ArticleState state, int page, int size) {
        if (page < 1 || page > 1_000_000 || size < 1 || size > 100) throw ApiException.invalid();
        return read.execute(tx -> {
            stage(READ);
            return repository.list(user, state, page, size);
        });
    }
    public Draft draft(long user,long id){return read.execute(tx->{Article a=repository.owned(user,id,false);if(a.state().equals("DELETED"))throw ApiException.notFound();return view(a);});}
    private Draft view(Article a){return new Draft(a.id(),a.state(),a.revision(),repository.content(a.id()),repository.images(a.id()),repository.referenced(a.id()));}
    public PublishPreview preview(long user, long id, long expected) {
        return read.execute(tx -> {
            Article article = repository.owned(user, id, false);
            if (article.state().equals("DELETED")) throw ApiException.notFound();
            revision(article, expected);
            Content content = repository.content(id);
            var refs = markdown.inspect(content.body());
            var images = publicationImages(id, refs);
            var missing = missingFields(content, refs);
            String blocker = null;
            if (article.state().equals("ADMIN_HIDDEN")) blocker = "STATE_CONFLICT";
            else if (repository.restricted(user, "PUBLISH")) blocker = "BEHAVIOR_RESTRICTED";
            boolean canPublish = blocker == null && missing.isEmpty();
            if (canPublish) {
                categories(content);
                verifyPublicationImages(images);
            }
            return new PublishPreview(id, article.state(), article.revision(), content,
                    images.stream().map(ImageRow::view).toList(), publicationSummary(content, refs),
                    "PUBLIC", missing, blocker, canPublish);
        });
    }
    public Draft save(long user,long id,long expected,Content content){
        var references=markdown.inspect(content.body());
        return RequestTrace.write(write,tx->{Article a=repository.owned(user,id,true);editable(a);revision(a,expected);categories(content);stage(ATTACHMENT);repository.imageReferences(id,references.imageIds());stage(PERSIST);repository.save(id,content,references.imageIds(),clock.instant());return view(repository.owned(user,id,false));});
    }
    public Published publish(long user,long id,long expected,String request){return RequestTrace.write(write,tx->{
        Article a=repository.owned(user,id,true);editable(a);repository.lockUser(user);
        stage(RECEIPT);Published previous=repository.published(id,request,expected);if(previous!=null){if(!a.state().equals("PUBLISHED"))throw conflict("STATE_CONFLICT");audit.unchanged(Action.ARTICLE_PUBLISH,ObjectType.ARTICLE);return previous;}
        repository.assertUnrestricted(user,"PUBLISH");revision(a,expected);Content c=repository.content(id);var refs=markdown.inspect(c.body());categories(c);
        var images = publicationImages(id, refs);
        var missing = missingFields(c, refs);
        if(!missing.isEmpty())throw new ApiException(HttpStatus.valueOf(422),"PUBLISH_INCOMPLETE","发布前请补充："+String.join("、",missing));
        verifyPublicationImages(images);
        stage(PERSIST);Published published=repository.publish(a,c,publicationSummary(c, refs),request,clock.instant());
        audit.changed(user,Action.ARTICLE_PUBLISH,ObjectType.ARTICLE,id,a.revision(),published.revision(),State.valueOf(a.state()),State.PUBLISHED);return published;
    });}
    private List<ImageRow> publicationImages(long article, MarkdownReferences.References refs) {
        stage(ATTACHMENT);
        return refs.imageIds().stream().map(id -> repository.image(id)
                .filter(image -> image.articleId() == article).orElseThrow(ApiException::notFound)).toList();
    }
    private void verifyPublicationImages(List<ImageRow> images) {
        if (images.isEmpty()) return;
        stage(STORAGE);
        for (ImageRow image : images) files.read(image.id(), image.size(), image.digest());
    }
    private List<String> missingFields(Content content, MarkdownReferences.References refs) {
        var missing = new ArrayList<String>();
        if (content.title().isBlank()) missing.add("title");
        if (content.tags().jobIds().isEmpty()) missing.add("jobIds");
        if (content.tags().majorIds().isEmpty()) missing.add("majorIds");
        if (content.experienceStage().isBlank()) missing.add("experienceStage");
        if (content.sourceType() == null || (!allowDemoContent && "DEMO".equals(content.sourceType())))
            missing.add("sourceType");
        if (refs.readableText().isBlank() && refs.imageIds().isEmpty()) missing.add("body或有效上传图片");
        if ("CURATED".equals(content.sourceType()) && content.sourceNote().isBlank()) missing.add("sourceNote");
        return List.copyOf(missing);
    }
    private static String publicationSummary(Content content, MarkdownReferences.References refs) {
        return content.summary().isBlank() ? MarkdownReferences.summary(refs.readableText()) : content.summary();
    }
    public StateResult changeState(long user,long id,long expected,String action){return RequestTrace.write(write,tx->{
        Article a=repository.owned(user,id,true);String target=action.equals("unpublish")?"AUTHOR_OFFLINE":action.equals("restore")?"PUBLISHED":"DELETED";
        Action operation=action.equals("unpublish")?Action.ARTICLE_UNPUBLISH:action.equals("restore")?Action.ARTICLE_RESTORE:Action.ARTICLE_DELETE;
        if(target.equals("PUBLISHED"))repository.lockUser(user);
        if(a.state().equals(target)){audit.unchanged(operation,ObjectType.ARTICLE);return new StateResult(id,target,a.revision());}
        if(!target.equals("DELETED")){
            editable(a);
            if(action.equals("unpublish")&&!a.state().equals("PUBLISHED"))throw conflict("STATE_CONFLICT");
            if(action.equals("restore")&&!a.state().equals("AUTHOR_OFFLINE"))throw conflict("STATE_CONFLICT");
        }
        if(target.equals("PUBLISHED"))repository.assertUnrestricted(user,"PUBLISH");revision(a,expected);stage(PERSIST);repository.state(id,target,clock.instant());
        audit.changed(user,operation,ObjectType.ARTICLE,id,a.revision(),a.revision()+1,State.valueOf(a.state()),State.valueOf(target));return new StateResult(id,target,a.revision()+1);
    });}
    public Image upload(long user,long article,String request,MultipartFile multipart){
        // Reject foreign/noneditable targets before reading or writing their upload body.
        Article initial=read.execute(tx->repository.owned(user,article,false));editable(initial);
        MediaStore.Validated validated=files.validate(multipart);
        return RequestTrace.write(write,tx->{Article a=repository.owned(user,article,true);editable(a);stage(RECEIPT);var previous=repository.uploaded(article,request);
            if(previous.isPresent()){if(!previous.get().digest().equals(validated.digest()))throw conflict("REQUEST_KEY_REUSED");files.read(previous.get().id(),previous.get().size(),previous.get().digest());return previous.get().view();}
            String id=UUID.randomUUID().toString();files.install(id,validated.bytes());
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){
                @Override public void afterCompletion(int status){if(status==STATUS_ROLLED_BACK)files.rollbackCreated(id);}
            });
            stage(PERSIST);repository.image(article,request,id,validated,clock.instant());return repository.image(id).orElseThrow().view();
        });
    }
    public record BinaryImage(byte[] bytes,String mime) {}
    public BinaryImage image(String id,String authorization){return read.execute(tx->{
        stage(TARGET);ImageRow image=repository.image(WritingInput.requestId(id)).orElseThrow(ApiException::notFound);
        if(!image.visible()){
            if(image.state().equals("DELETED")||authorization==null||!authorization.startsWith("Bearer "))throw ApiException.notFound();
            try{var me=auth.me(auth.authenticate(authorization.substring(7)));if(image.owner()==null||me.userId()!=image.owner())throw ApiException.notFound();}
            catch(ApiException failure){if(failure.status()==HttpStatus.UNAUTHORIZED||failure.status()==HttpStatus.FORBIDDEN)throw ApiException.notFound();throw failure;}
        }
        RequestTrace.article(image.articleId());return new BinaryImage(files.read(image.id(),image.size(),image.digest()),image.mime());
    });}
}
